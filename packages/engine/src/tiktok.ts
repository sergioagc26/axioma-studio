import { createHash, randomBytes } from 'node:crypto';
import { open, rm } from 'node:fs/promises';
import path from 'node:path';
import { envValue, setEnvValue } from './env.ts';
import { WORKSPACE } from './paths.ts';
import { fail, failKind, pause, redact, takeLock, type Account, type SocialError } from './social.ts';

/**
 * TikTok por Login Kit (app de escritorio) y la Content Posting API.
 * Solo se envía el video como BORRADOR a la bandeja de TikTok de la cuenta (permiso video.upload):
 * la persona abre la app de TikTok, toca la notificación, escribe o pega el texto y publica ella.
 * Publicar directo (video.publish) exige que TikTok audite la app; sin auditoría solo deja
 * publicar en privado, así que aquí no se usa.
 * Los permisos viven solo en el .env: TT_TOKEN_<id> (acceso, dura 2 h) y TT_REFRESH_<id>
 * (renovación, 180 días). Cada renovación da una clave de renovación nueva y la anterior deja de
 * valer; como el studio y el MCP son procesos distintos, se renueva con un candado en disco y la
 * nueva se guarda antes de usar nada. Ninguna función exportada devuelve un permiso.
 */
const AUTH = 'https://www.tiktok.com/v2/auth/authorize/';
const API = 'https://open.tiktokapis.com';
/** Ver el nombre de la cuenta y subir videos como borrador. */
export const TT_SCOPES = ['user.info.basic', 'video.upload'];
const MB = 1024 * 1024;

async function ttApp(): Promise<{ key: string; secret: string }> {
  const key = await envValue('TIKTOK_CLIENT_KEY'), secret = await envValue('TIKTOK_CLIENT_SECRET');
  if (!key || !secret) throw new Error('Pon primero los datos de tu app de TikTok (Client Key y Client Secret).');
  return { key, secret };
}

// --- Conectar ---
/**
 * PKCE de TikTok para escritorio: el «challenge» es el SHA-256 del «verifier» en HEXADECIMAL
 * (no en base64url, como en el estándar). El verifier: 64 caracteres de [A-Za-z0-9_-].
 */
export function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('hex') };
}

/** Dirección de TikTok donde la persona da permiso. */
export async function ttAuthUrl(state: string, challenge: string, redirect: string): Promise<string> {
  const { key } = await ttApp();
  const q = new URLSearchParams({ client_key: key, response_type: 'code', scope: TT_SCOPES.join(','), redirect_uri: redirect, state, code_challenge: challenge, code_challenge_method: 'S256' });
  return `${AUTH}?${q}`;
}

// --- Errores ---
const RECONNECT = new Set(['access_token_invalid', 'scope_not_authorized', 'invalid_grant', 'invalid_token', 'token_expired', 'invalid_client']);

/**
 * Traduce un error de TikTok a español y lo clasifica como los de Meta. TikTok responde de dos
 * formas: las de OAuth {error, error_description} y las de la API {error: {code, message}}
 * (code «ok» es que salió bien). El mensaje nunca lleva permisos: `secrets` son los valores enviados.
 */
export function ttError(status: number, body: unknown, secrets: (string | undefined)[] = []): SocialError {
  const b = (body ?? {}) as Record<string, any>;
  const code = String((typeof b.error === 'string' ? b.error : b.error?.code) ?? '');
  const raw = String((typeof b.error === 'string' ? b.error_description : b.error?.message) ?? '');
  if (code === 'invalid_client') return fail('TikTok no reconoce los datos de tu app (Client Key o Client Secret). Revísalos en «Cuentas».', 'reconectar');
  if (RECONNECT.has(code) || status === 401) return fail('TikTok pidió volver a conectar la cuenta. Abre «Cuentas» y pulsa «Conectar con TikTok».', 'reconectar');
  if (code === 'rate_limit_exceeded' || code === 'internal_error' || status === 429 || status >= 500) return fail('TikTok pide esperar antes de seguir. Inténtalo en unos minutos.', 'espera');
  if (code === 'spam_risk_too_many_pending_share') return fail('TikTok ya tiene 5 borradores sin publicar de esta cuenta en las últimas 24 horas. Publica o borra los de tu bandeja de TikTok y vuelve a intentarlo.');
  if (code === 'spam_risk_user_banned_from_posting') return fail('TikTok no deja publicar a esta cuenta por ahora. Revísalo en la app de TikTok.');
  let detail = redact(raw);
  for (const s of secrets) if (s && s.length >= 6) detail = detail.split(s).join('…');
  return fail(detail ? `TikTok respondió: ${detail.slice(0, 200)}` : `TikTok respondió con el error ${status}${code && /^[a-z_]{3,60}$/.test(code) ? ` (${code})` : ''}.`);
}

// --- Llamadas ---
type Body = { json?: unknown; form?: Record<string, string>; query?: Record<string, string> };

/** Una llamada a la API de TikTok. El permiso va en la cabecera; los datos, en el cuerpo. */
async function call<T = any>(method: 'GET' | 'POST', route: string, token: string | null, o: Body = {}, secrets: (string | undefined)[] = []): Promise<T> {
  const url = `${API}${route}${o.query ? `?${new URLSearchParams(o.query)}` : ''}`;
  const type = o.json !== undefined ? 'application/json; charset=UTF-8' : o.form ? 'application/x-www-form-urlencoded' : undefined;
  let r: Response;
  try {
    r = await fetch(url, {
      method, signal: AbortSignal.timeout(60_000),
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(type ? { 'Content-Type': type } : {}) },
      body: o.json !== undefined ? JSON.stringify(o.json) : o.form ? new URLSearchParams(o.form).toString() : undefined,
    });
  } catch { throw fail('No se pudo hablar con TikTok. Revisa tu conexión a internet.', 'espera'); }
  const body = await r.json().catch(() => null);
  const err = typeof body?.error === 'string' ? body.error : body?.error?.code;
  if (!r.ok || (err && err !== 'ok')) throw ttError(r.status, body, [token ?? undefined, ...secrets]);
  return body as T;
}

interface TokenResp { access_token: string; expires_in?: number; refresh_token: string; refresh_expires_in?: number; open_id: string; scope?: string }

/** Pide un permiso a TikTok (con el código de la conexión o con la clave de renovación). */
async function tokenCall(form: Record<string, string>): Promise<TokenResp> {
  const { key, secret } = await ttApp();
  const r = await call<TokenResp>('POST', '/v2/oauth/token/', null, { form: { client_key: key, client_secret: secret, ...form } }, [secret, form.code, form.refresh_token, form.code_verifier]);
  if (!r?.access_token || !r.refresh_token || !r.open_id) throw fail('TikTok no devolvió el permiso. Vuelve a pulsar «Conectar con TikTok».', 'reconectar');
  return r;
}

/** Id de la cuenta para las claves del .env: no se guarda el open_id, solo un resumen. */
export const ttKeyId = (openId: string) => createHash('sha256').update(openId).digest('hex').slice(0, 16).toUpperCase();
const inSeconds = (s?: number) => (Number(s) > 0 ? new Date(Date.now() + Number(s) * 1000).toISOString() : undefined);

/** Guarda los dos permisos: primero el de renovación (si no, otro proceso podría usar uno que ya no vale). */
async function saveTokens(id: string, t: TokenResp): Promise<string | undefined> {
  await setEnvValue(`TT_REFRESH_${id}`, t.refresh_token);
  await setEnvValue(`TT_TOKEN_${id}`, t.access_token);
  return inSeconds(t.refresh_expires_in);
}

export interface TtConnected { keyId: string; nombre: string; envKey: string; refreshKey: string; caduca?: string }

/** Termina la conexión: canjea el código (con su verifier), guarda los permisos y lee el nombre de la cuenta. */
export async function ttConnectWithCode(code: string, verifier: string, redirect: string): Promise<TtConnected> {
  const t = await tokenCall({ code, grant_type: 'authorization_code', redirect_uri: redirect, code_verifier: verifier });
  const scopes = String(t.scope ?? '').split(',').map((s) => s.trim());
  if (!scopes.includes('video.upload')) throw fail('No se dio permiso para subir videos. Vuelve a pulsar «Conectar con TikTok» y acepta todos los permisos.');
  const id = ttKeyId(t.open_id);
  const caduca = await saveTokens(id, t);
  let nombre = 'Cuenta de TikTok';
  try {
    const u = await call('GET', '/v2/user/info/', t.access_token, { query: { fields: 'open_id,display_name' } });
    const n = String(u?.data?.user?.display_name ?? '').replace(/[\u0000-\u001f]/g, '').trim();
    if (n) nombre = n.slice(0, 80);
  } catch { /* el nombre es solo para verlo; la cuenta queda conectada igual */ }
  return { keyId: id, nombre, envKey: `TT_TOKEN_${id}`, refreshKey: `TT_REFRESH_${id}`, caduca };
}

/**
 * Un permiso de acceso recién renovado. Se renueva al empezar cada envío, con un candado en disco
 * para que el studio y el MCP no renueven a la vez (la clave vieja deja de valer al renovar).
 * Devuelve el permiso y cuándo caduca la nueva clave de renovación.
 */
export async function ttFreshToken(a: Account): Promise<{ token: string; caduca?: string }> {
  if (!a.refreshKey) throw fail('Esta cuenta de TikTok no tiene su permiso guardado. Abre «Cuentas» y conéctala otra vez.', 'reconectar');
  const id = a.refreshKey.replace(/^TT_REFRESH_/, '');
  const lock = path.join(WORKSPACE, `tiktok-${id}.lock`);
  for (let i = 0; !(await takeLock(lock)); i++) {
    if (i >= 60) throw fail('Otra parte de la app está renovando el permiso de TikTok. Inténtalo en un minuto.', 'espera');
    await pause(500);
  }
  try {
    // Se lee dentro del candado: si otro proceso acaba de renovar, aquí ya está la clave nueva.
    const refresh = await envValue(a.refreshKey);
    if (!refresh) throw fail('Esta cuenta de TikTok no tiene su permiso guardado. Abre «Cuentas» y conéctala otra vez.', 'reconectar');
    const t = await tokenCall({ grant_type: 'refresh_token', refresh_token: refresh });
    const caduca = await saveTokens(id, t);
    return { token: t.access_token, caduca };
  } finally {
    await rm(lock, { force: true }).catch(() => {});
  }
}

/** Retira el permiso en TikTok al desconectar. Si falla (sin internet, ya caducado), sigue igual. */
export async function ttRevoke(a: Account): Promise<void> {
  try {
    const token = await envValue(a.envKey);
    if (!token) return;
    const { key, secret } = await ttApp();
    await call('POST', '/v2/oauth/revoke/', null, { form: { client_key: key, client_secret: secret, token } }, [secret, token]);
  } catch { /* se borra igual de este computador */ }
}

// --- Enviar el borrador ---
/**
 * Cómo partir el video: hasta 64 MB va entero; si es más grande, en trozos de 32 MB (TikTok pide
 * de 5 a 64 MB; el último se lleva lo que sobra y puede llegar a 128 MB).
 */
export function chunkPlan(size: number): { chunk: number; count: number } {
  if (size <= 64 * MB) return { chunk: size, count: 1 };
  const chunk = 32 * MB;
  return { chunk, count: Math.floor(size / chunk) };
}

const FAIL: Record<string, string> = {
  file_format_check_failed: 'TikTok no acepta el formato del video. Expórtalo otra vez en MP4.',
  duration_check_failed: 'TikTok no acepta la duración del video.',
  frame_rate_check_failed: 'TikTok no acepta las imágenes por segundo del video (pide entre 23 y 60).',
  picture_size_check_failed: 'TikTok no acepta el tamaño de imagen del video.',
  internal: 'TikTok tuvo un fallo interno al recibir el video. Inténtalo otra vez en unos minutos.',
};
const failReason = (r: unknown) => FAIL[String(r)] ?? `TikTok no pudo recibir el video${typeof r === 'string' && /^[a-z_]{3,60}$/.test(r) ? ` (${r})` : ''}.`;

/** Sube un trozo. 206: faltan más · 201: completo. Los fallos del servidor se reintentan dos veces. */
async function putChunk(url: string, buf: Buffer, first: number, total: number): Promise<number> {
  for (let t = 0; ; t++) {
    let r: Response | null = null;
    try {
      r = await fetch(url, { method: 'PUT', signal: AbortSignal.timeout(300_000), headers: { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${first}-${first + buf.length - 1}/${total}` }, body: new Uint8Array(buf) });
    } catch { r = null; }
    if (r && (r.status === 201 || r.status === 206)) return r.status;
    if (r?.status === 403) throw fail('La dirección de subida de TikTok caducó (vale una hora). Vuelve a intentarlo.');
    if (r && r.status < 500) throw fail(`TikTok rechazó el video al subirlo (error ${r.status}).`);
    if (t >= 2) throw fail('No se pudo subir el video a TikTok. Revisa tu conexión e inténtalo otra vez.', 'espera');
    await pause(2000 * (t + 1));
  }
}

export type TtStage = 'preparando' | 'subiendo' | 'procesando';
export interface TtSent { publishId: string; estado: 'borrador' | 'publicado'; caduca?: string; aviso?: string }

/**
 * Envía el MP4 a la bandeja de TikTok como borrador: pide la subida, manda el archivo (por trozos
 * si es grande) y espera a que TikTok lo deje en la bandeja. No publica nada: eso lo hace la
 * persona en la app de TikTok.
 */
export async function ttSendDraft(a: Account, o: { file: string; size: number; onStage?: (s: TtStage, progress: number) => void | Promise<void>; onPublishId?: (id: string) => void | Promise<void> }): Promise<TtSent> {
  await o.onStage?.('preparando', 0.05);
  const { token, caduca } = await ttFreshToken(a);
  const { chunk, count } = chunkPlan(o.size);
  const init = await call('POST', '/v2/post/publish/inbox/video/init/', token, { json: { source_info: { source: 'FILE_UPLOAD', video_size: o.size, chunk_size: chunk, total_chunk_count: count } } });
  const publishId = String(init?.data?.publish_id ?? ''), uploadUrl = String(init?.data?.upload_url ?? '');
  if (!publishId || !uploadUrl) throw fail('TikTok no dio una dirección para subir el video.');
  // El video solo se manda a una dirección de TikTok.
  if (!/^https:\/\/([a-z0-9-]+\.)*tiktokapis\.com\//i.test(uploadUrl)) throw fail('TikTok dio una dirección de subida que no es la esperada. No se envió el video.');
  await o.onPublishId?.(publishId);
  await o.onStage?.('subiendo', 0.15);
  const fh = await open(o.file, 'r');
  try {
    for (let i = 0; i < count; i++) {
      const first = i * chunk;
      const len = i === count - 1 ? o.size - first : chunk;
      const buf = Buffer.alloc(len);
      const { bytesRead } = await fh.read(buf, 0, len, first);
      if (bytesRead !== len) throw fail('El video cambió mientras se subía. Vuelve a intentarlo.');
      const st = await putChunk(uploadUrl, buf, first, o.size);
      if (i === count - 1 && st !== 201) throw fail('TikTok no confirmó que recibió el video completo. Vuelve a intentarlo.');
      await o.onStage?.('subiendo', 0.15 + 0.6 * ((i + 1) / count));
    }
  } finally { await fh.close(); }
  await o.onStage?.('procesando', 0.8);
  // TikTok tarda un poco en dejarlo en la bandeja. Se pregunta cada 3 s (máximo 30 por minuto), unos 2 min.
  for (let i = 0; i < 40; i++) {
    const st = await call('POST', '/v2/post/publish/status/fetch/', token, { json: { publish_id: publishId } }).catch((e) => {
      if (failKind(e) === 'reconectar') throw e;
      return null;
    });
    const s = st?.data?.status;
    if (s === 'SEND_TO_USER_INBOX') return { publishId, estado: 'borrador', caduca };
    if (s === 'PUBLISH_COMPLETE') return { publishId, estado: 'publicado', caduca };
    if (s === 'FAILED') throw fail(failReason(st?.data?.fail_reason));
    await pause(3000);
  }
  return { publishId, estado: 'borrador', caduca, aviso: 'TikTok sigue procesando el video: llegará a tu bandeja de TikTok en unos minutos.' };
}
