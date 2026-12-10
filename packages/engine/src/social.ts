import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { publishPack, publishText, type Project } from '@axioma/schema';
import { ensureEntry, listEntries, localNow, setRemote, updateEntry, type Remote } from './calendar.ts';
import { envValue, removeEnvValue } from './env.ts';
import { fbPublish, igAddPage, igAuthUrl, igConnectWithCode, igConnectWithToken, igMetrics, igPublish, igQuota, type IgConnected, type IgStage } from './instagram.ts';
import { readKit } from './kit.ts';
import { pkce, ttAuthUrl, ttConnectWithCode, ttRevoke, ttSendDraft, type TtConnected, type TtStage } from './tiktok.ts';
import { probe } from './media.ts';
import { listProjects } from './ops.ts';
import { P, WORKSPACE, slugify } from './paths.ts';
import { learnFromResults } from './results.ts';
import { readProject, readTranscript, writeJsonAtomic } from './store.ts';

/**
 * Publicar en redes desde la app: cuentas conectadas, elegir y revisar el video, publicarlo y
 * traer sus cifras. Instagram y páginas de Facebook (instagram.ts) y TikTok (tiktok.ts). En TikTok
 * el video llega como BORRADOR a la bandeja de la cuenta y la persona lo publica desde la app de TikTok.
 * Los permisos (tokens) viven solo en el .env: aquí y en workspace/cuentas.json nunca hay ninguno,
 * y ninguna función de este módulo los devuelve. Publicar es público y no se deshace: nada se
 * publica solo, siempre lo pide una persona.
 * (social.ts, instagram.ts y tiktok.ts se importan entre sí; solo se usan dentro de funciones.)
 */
export type Red = 'instagram' | 'facebook' | 'tiktok';
/** Nombre de la red para los mensajes. */
export const RED_NAME: Record<Red, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok' };

/** Una cuenta conectada. `envKey` es el NOMBRE de la clave del .env donde está su permiso, no el permiso. */
export interface Account {
  id: string; red: Red; usuario: string; nombre?: string; igUserId?: string; pageId?: string; envKey: string;
  /** Qué permiso funcionó la última vez: el de la página o el de la persona. */
  tokenKind?: 'pagina' | 'usuario';
  connectedAt: string;
  /** Algo que conviene saber (p. ej. falta permiso para publicar en esa página). */
  aviso?: string;
  /** Con error, la cuenta hay que conectarla otra vez. */
  error?: string;
  /** TikTok: NOMBRE de la clave del .env con el permiso de renovación (no el permiso). */
  refreshKey?: string;
  /** TikTok: cuándo caduca el permiso de renovación (a los 180 días de conectar). */
  caduca?: string;
}
interface AccountsFile { cuentas: Account[]; porCliente: Record<string, Partial<Record<Red, string>>>; /** Cuándo caduca el permiso de Facebook (unos 60 días). */ userTokenExpiresAt?: string }

const FILE = path.join(WORKSPACE, 'cuentas.json');
const PORT = Number(process.env.SE_STUDIO_PORT ?? 4747);
const DAY = 86_400_000;
const NO_ACCOUNT = 'Conecta la cuenta en Proyectos → «Cuentas».';
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// --- Errores de las redes ---
/** 'reconectar': el permiso ya no vale · 'espera': inténtalo más tarde · 'otro': lo demás. */
export type FailKind = 'reconectar' | 'espera' | 'otro';
export type SocialError = Error & { kind: FailKind; code?: number; waitMin?: number };

export function fail(message: string, kind: FailKind = 'otro', extra: { code?: number; waitMin?: number } = {}): SocialError {
  return Object.assign(new Error(message), { kind, ...extra });
}
export function failKind(e: unknown): FailKind {
  const k = (e as { kind?: unknown } | null)?.kind;
  return k === 'reconectar' || k === 'espera' ? k : 'otro';
}

/** Quita permisos y claves de un texto antes de mostrarlo o escribirlo en un registro. */
export function redact(text: string): string {
  return text
    .replace(/\b(access_token|refresh_token|client_secret|code_verifier|upload_token|fb_exchange_token|input_token|code|token|clave)=[^&\s"'<>]+/gi, '$1=…')
    .replace(/("(?:access_token|refresh_token|client_secret|code_verifier|token)"\s*:\s*")[^"]+/gi, '$1…')
    .replace(/\b(Bearer|OAuth)\s+[\w.|~+/=!*-]{8,}/g, '$1 …')
    .replace(/\bEAA[A-Za-z0-9]{20,}/g, '…')
    // Los permisos de TikTok empiezan por «act.» (acceso) y «rft.» (renovación).
    .replace(/\b(act|rft)\.[A-Za-z0-9!*_.~-]{10,}/g, '…');
}

/** Espera entre consultas a la red (en las pruebas no se espera). */
export function pause(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, process.env.VITEST ? 1 : ms));
}

function onlyInstagram(red: unknown): asserts red is 'instagram' {
  if (red !== 'instagram') throw new Error('Por ahora solo se puede publicar en Instagram y en páginas de Facebook, y las dos se conectan juntas desde «Instagram».');
}

/** Redes que se conectan con su botón en «Cuentas»: Instagram (con sus páginas de Facebook) y TikTok. */
function canConnect(red: unknown): asserts red is 'instagram' | 'tiktok' {
  if (red !== 'instagram' && red !== 'tiktok') throw new Error('Por ahora solo se conectan Instagram (con sus páginas de Facebook) y TikTok.');
}

/** Redes donde ya se puede publicar: Instagram, páginas de Facebook y TikTok (como borrador). */
function canPublish(red: unknown): asserts red is Red {
  if (red !== 'instagram' && red !== 'facebook' && red !== 'tiktok') throw new Error('Por ahora solo se puede publicar en Instagram, en páginas de Facebook y en TikTok.');
}

// --- Cuentas (workspace/cuentas.json, sin permisos) ---
/** `strict`: si el archivo existe pero no se puede leer, falla (para no guardar encima una lista vacía). */
export async function readAccounts(strict = false): Promise<AccountsFile> {
  try {
    const j = JSON.parse(await readFile(FILE, 'utf8')) as Partial<AccountsFile>;
    return { ...j, cuentas: j.cuentas ?? [], porCliente: j.porCliente ?? {} };
  } catch (e) {
    if (strict && (e as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('No se pudo leer workspace/cuentas.json. No se cambió nada.');
    return { cuentas: [], porCliente: {} };
  }
}

export async function writeAccounts(f: AccountsFile): Promise<void> {
  await mkdir(WORKSPACE, { recursive: true });
  // Atómico: quien lo lea a la vez nunca ve el archivo vacío ni a medias.
  await writeJsonAtomic(FILE, f);
}

// Los cambios van en fila: publicar y traer cifras a la vez no se pisan.
let line: Promise<unknown> = Promise.resolve();
function editAccounts(fn: (f: AccountsFile) => void): Promise<void> {
  const next = line.then(async () => { const f = await readAccounts(true); fn(f); await writeAccounts(f); });
  line = next.catch(() => {});
  return next;
}

/** Tras usar una cuenta: recuerda qué permiso funcionó y quita (o pone) su error. */
async function settle(a: Account, kindBefore: Account['tokenKind'], error?: string) {
  if (a.tokenKind === kindBefore && a.error === error) return;
  await editAccounts((f) => {
    const x = f.cuentas.find((c) => c.id === a.id);
    if (x) { x.tokenKind = a.tokenKind; x.error = error; }
  });
  a.error = error;
}

export interface RedStatus {
  /** ¿Están puestos el App ID y el App Secret? */
  app: boolean;
  /** ¿Está puesto el Configuration ID (Facebook Login for Business)? */
  config: boolean;
  /** Dirección de retorno que se registra en el panel de Meta. */
  retorno: string;
  /** Cuándo caduca el permiso de Facebook y, si falta poco, el aviso. */
  caduca?: string; aviso?: string;
  cuentas: { id: string; usuario: string; nombre?: string; estado: 'ok' | 'reconectar'; error?: string; aviso?: string }[];
}

/** TikTok en la pantalla «Cuentas»: si están los datos de la app, la dirección de retorno y las cuentas. */
export interface TikTokStatus { app: boolean; retorno: string; aviso?: string; cuentas: RedStatus['cuentas'] }

const publicAccount = (a: Account, hasToken = true): RedStatus['cuentas'][number] => ({ id: a.id, usuario: a.usuario, nombre: a.nombre, estado: a.error || !hasToken ? 'reconectar' : 'ok', error: a.error, aviso: a.aviso });
const dayName = (iso: string) => new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'long' });

/** Cuentas de TikTok: valen mientras tengan su permiso de renovación y no haya caducado. */
async function tiktokStatus(f: AccountsFile): Promise<TikTokStatus> {
  const tt = f.cuentas.filter((x) => x.red === 'tiktok');
  const expired = (a: Account) => Boolean(a.caduca && Date.parse(a.caduca) <= Date.now());
  const cuentas = await Promise.all(tt.map(async (a) => publicAccount(expired(a) ? { ...a, error: a.error ?? 'el permiso de TikTok caducó' } : a, Boolean(a.refreshKey && (await envValue(a.refreshKey))))));
  const soon = tt.filter((a) => a.caduca && !expired(a) && Date.parse(a.caduca) - Date.now() < 7 * DAY).sort((a, b) => a.caduca!.localeCompare(b.caduca!))[0];
  return {
    app: Boolean((await envValue('TIKTOK_CLIENT_KEY')) && (await envValue('TIKTOK_CLIENT_SECRET'))),
    retorno: callbackUrl('tiktok'),
    aviso: soon ? `El permiso de TikTok de «${soon.usuario}» caduca el ${dayName(soon.caduca!)}. Conecta otra vez antes de ese día.` : undefined,
    cuentas,
  };
}

/** Qué hay conectado, para la pantalla «Cuentas». Solo nombres y estados: ningún permiso. */
export async function socialStatus(): Promise<{ instagram: RedStatus; facebook: { cuentas: RedStatus['cuentas'] }; tiktok: TikTokStatus }> {
  const f = await readAccounts();
  const user = Boolean(await envValue('META_USER_TOKEN'));
  const cuentas: RedStatus['cuentas'] = [];
  for (const a of f.cuentas.filter((x) => x.red === 'instagram')) cuentas.push(publicAccount(a, user || Boolean(await envValue(a.envKey))));
  const left = f.userTokenExpiresAt ? Date.parse(f.userTokenExpiresAt) - Date.now() : null;
  const day = f.userTokenExpiresAt ? new Date(f.userTokenExpiresAt).toLocaleDateString('es', { day: 'numeric', month: 'long' }) : '';
  return {
    instagram: {
      app: Boolean((await envValue('META_APP_ID')) && (await envValue('META_APP_SECRET'))),
      config: Boolean(await envValue('META_CONFIG_ID')),
      retorno: callbackUrl('instagram'),
      caduca: f.userTokenExpiresAt,
      aviso: left == null || !cuentas.length ? undefined
        : left <= 0 ? `El permiso de Facebook caducó el ${day}. Conecta otra vez.`
        : left < 7 * DAY ? `El permiso de Facebook caduca el ${day}. Conecta otra vez antes de ese día.` : undefined,
      cuentas,
    },
    facebook: { cuentas: await Promise.all(f.cuentas.filter((x) => x.red === 'facebook').map(async (a) => publicAccount(a, user || Boolean(await envValue(a.envKey))))) },
    tiktok: await tiktokStatus(f),
  };
}

// --- Conectar ---
/**
 * Dirección a la que vuelve Facebook o TikTok tras dar permiso. Es «localhost» a propósito: Meta lo
 * admite en modo Desarrollo y TikTok, para apps de escritorio, solo admite localhost con puerto.
 */
export function callbackUrl(red: Red): string {
  canConnect(red);
  return `http://localhost:${PORT}/api/redes/${red}/callback`;
}

// Cada intento de conexión lleva una marca al azar que vale 10 minutos y una sola vez.
const STATE_MS = 10 * 60_000;
// En TikTok la marca guarda también el «verifier» de PKCE, que no sale de este proceso.
const states = new Map<string, { red: Red; at: number; verifier?: string }>();

export function newState(red: Red, verifier?: string): string {
  const now = Date.now();
  for (const [k, v] of states) if (now - v.at > STATE_MS || states.size >= 20) states.delete(k);
  const state = randomBytes(24).toString('base64url');
  states.set(state, { red, at: now, verifier });
  return state;
}

/** Comprueba la marca y la gasta: la marca entera, o null si no vale (desconocida, usada o vieja). */
function spendState(state: string | null) {
  const hit = state ? states.get(state) : undefined;
  if (state) states.delete(state);
  return hit && Date.now() - hit.at <= STATE_MS ? hit : null;
}

/** Comprueba la marca y la gasta. Devuelve la red, o null si no vale (desconocida, usada o vieja). */
export function takeState(state: string | null): Red | null {
  return spendState(state)?.red ?? null;
}

/** Dirección de Facebook o de TikTok donde el usuario da permiso. */
export async function connectUrl(red: Red): Promise<string> {
  canConnect(red);
  if (red === 'tiktok') {
    const { verifier, challenge } = pkce();
    return ttAuthUrl(newState(red, verifier), challenge, callbackUrl(red));
  }
  return igAuthUrl(newState(red), callbackUrl(red));
}

export interface Connected { conectadas: string[]; avisos: string[] }

/** Guarda en cuentas.json las cuentas encontradas (sus permisos ya quedaron en el .env). */
async function keepAccounts(found: IgConnected): Promise<Connected> {
  const fb = found.facebook ?? [];
  if (!found.cuentas.length && !fb.length) {
    throw new Error(`${found.paginas ? `Encontré ${found.paginas} página${found.paginas === 1 ? '' : 's'} de Facebook, pero ninguna tiene` : 'No encontré'} cuentas de Instagram profesionales vinculadas a tus páginas de Facebook. Si la página es de un cliente, añádela con su ID de página.`);
  }
  await editAccounts((f) => {
    for (const c of found.cuentas) {
      const id = `ig-${c.igUserId}`;
      const old = f.cuentas.find((x) => x.id === id);
      f.cuentas = [...f.cuentas.filter((x) => x.id !== id), { id, red: 'instagram', usuario: c.usuario, nombre: c.nombre, igUserId: c.igUserId, pageId: c.pageId, envKey: c.envKey, tokenKind: old?.tokenKind, connectedAt: new Date().toISOString(), aviso: c.aviso }];
    }
    for (const c of fb) {
      const id = `fb-${c.pageId}`;
      const old = f.cuentas.find((x) => x.id === id);
      f.cuentas = [...f.cuentas.filter((x) => x.id !== id), { id, red: 'facebook', usuario: c.nombre, nombre: 'Página de Facebook', pageId: c.pageId, envKey: c.envKey, tokenKind: old?.tokenKind, connectedAt: new Date().toISOString(), aviso: c.aviso }];
    }
    if (found.expiresAt !== undefined) f.userTokenExpiresAt = found.expiresAt ?? undefined;
  });
  return {
    conectadas: [...found.cuentas.map((c) => `@${c.usuario} (Instagram)`), ...fb.map((c) => `${c.nombre} (página de Facebook)`)],
    avisos: [
      ...(!found.cuentas.length ? [`Encontré ${found.paginas} página${found.paginas === 1 ? '' : 's'} de Facebook, pero ninguna tiene cuentas de Instagram profesionales vinculadas: conecté solo ${fb.length === 1 ? 'la página' : 'las páginas'} de Facebook.`] : []),
      ...new Set([...found.cuentas, ...fb].flatMap((c) => (c.aviso ? [c.aviso] : []))),
    ],
  };
}

/** Guarda en cuentas.json la cuenta de TikTok (sus permisos ya quedaron en el .env). */
async function keepTikTok(c: TtConnected): Promise<Connected> {
  const id = `tt-${c.keyId.toLowerCase()}`;
  await editAccounts((f) => {
    f.cuentas = [...f.cuentas.filter((x) => x.id !== id), { id, red: 'tiktok', usuario: c.nombre, envKey: c.envKey, refreshKey: c.refreshKey, caduca: c.caduca, connectedAt: new Date().toISOString() }];
  });
  return { conectadas: [`${c.nombre} (TikTok)`], avisos: [] };
}

/** Termina la conexión cuando Facebook o TikTok vuelve con el código. La marca `state` se comprueba antes que nada. */
export async function finishConnect(red: Red, query: URLSearchParams): Promise<Connected> {
  canConnect(red);
  const st = spendState(query.get('state'));
  if (st?.red !== red) throw new Error('Este enlace de conexión ya no vale. Vuelve a pulsar Conectar.');
  const site = red === 'tiktok' ? 'TikTok' : 'Facebook';
  const code = query.get('code');
  if (!code) throw new Error(query.get('error') ? `No se dio permiso en ${site}. Vuelve a pulsar Conectar y acepta los permisos.` : `${site} no devolvió el código de conexión. Vuelve a pulsar Conectar.`);
  if (red === 'tiktok') return keepTikTok(await ttConnectWithCode(code, st.verifier ?? '', callbackUrl(red)));
  return keepAccounts(await igConnectWithCode(code, callbackUrl(red)));
}

/** Conecta con un token pegado (el del Graph API Explorer). El token no vuelve a salir de aquí. */
export async function connectWithToken(red: Red, token: string): Promise<Connected> {
  onlyInstagram(red);
  const clean = String(token ?? '').replace(/[\s"']/g, '');
  if (clean.length < 30) throw new Error('El token parece incompleto.');
  return keepAccounts(await igConnectWithToken(clean));
}

/** Añade la cuenta de Instagram de una página por su ID (cuando la página de un cliente no sale en la lista). */
export async function connectPage(red: Red, pageId: string): Promise<Connected> {
  onlyInstagram(red);
  return keepAccounts(await igAddPage(String(pageId ?? '').trim()));
}

/** Desconecta una cuenta: borra su permiso del .env y la quita de la lista. */
export async function disconnectAccount(id: string): Promise<void> {
  const f = await readAccounts();
  const a = f.cuentas.find((x) => x.id === id);
  if (!a) throw new Error('Esa cuenta ya no está conectada.');
  // En TikTok se retira también el permiso en la propia TikTok (si no se puede, se borra igual de aquí).
  if (a.red === 'tiktok') {
    await ttRevoke(a);
    if (a.refreshKey) await removeEnvValue(a.refreshKey);
  }
  await removeEnvValue(a.envKey);
  // Sin más cuentas de Instagram ni páginas de Facebook, tampoco se guarda el permiso de Facebook.
  const last = !f.cuentas.some((x) => x.id !== id && (x.red === 'instagram' || x.red === 'facebook'));
  if (last && (a.red === 'instagram' || a.red === 'facebook')) await removeEnvValue('META_USER_TOKEN');
  await editAccounts((g) => {
    g.cuentas = g.cuentas.filter((x) => x.id !== id);
    for (const c of Object.values(g.porCliente)) for (const r of Object.keys(c) as Red[]) if (c[r] === id) delete c[r];
    if (last && (a.red === 'instagram' || a.red === 'facebook')) g.userTokenExpiresAt = undefined;
  });
}

/** La cuenta donde publicar: la elegida, la que se usó la última vez con ese cliente, o la única que hay. */
export async function accountFor(client: string | undefined, red: Red, accountId?: string): Promise<Account> {
  const f = await readAccounts();
  const all = f.cuentas.filter((a) => a.red === red);
  if (!all.length) throw new Error(NO_ACCOUNT);
  if (accountId) {
    const hit = all.find((a) => a.id === accountId);
    if (!hit) throw new Error('Esa cuenta ya no está conectada. Abre «Cuentas».');
    return hit;
  }
  const remembered = all.find((a) => a.id === f.porCliente[slugify(client ?? 'personal')]?.[red]);
  if (remembered) return remembered;
  if (all.length > 1) throw new Error('Elige a qué cuenta publicar.');
  return all[0];
}

// --- El video y su texto ---
/**
 * Entre los archivos de una carpeta, el último video vertical exportado de un reel. Los nombres
 * son <id>-<fecha>[-4x5|-1x1|-16x9][-gancho-x].mp4: se descartan los otros formatos y los
 * intermedios; las variantes de gancho son verticales y valen. Sin ninguno, null.
 */
export function pickVertical(names: string[], projectId: string): string | null {
  const hits = names.flatMap((n) => {
    if (!n.startsWith(`${projectId}-`) || n.includes('.sin-nivelar')) return [];
    const m = /^(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2})(.*)\.mp4$/i.exec(n.slice(projectId.length + 1));
    return m && !/-(4x5|1x1|16x9)(-|$)/.test(m[2]) ? [{ n, stamp: m[1], extra: m[2] }] : [];
  });
  // El más reciente; con la misma fecha, el que no es variante.
  hits.sort((a, b) => b.stamp.localeCompare(a.stamp) || a.extra.length - b.extra.length);
  return hits[0]?.n ?? null;
}

export interface VideoInfo { file: string; size: number; duration: number; fps: number; width: number; height: number }

/** El último MP4 vertical exportado del reel (en su carpeta `renders` o en la que eligió el usuario). */
export async function latestVertical(dir: string, project: Project): Promise<VideoInfo> {
  const custom = project.export.folder?.trim();
  const folders = [path.join(dir, P.renders), custom ? path.resolve(custom.replace(/^~(?=$|\/)/, os.homedir())) : ''].filter((f) => f && existsSync(f));
  const found = new Map<string, string>();
  for (const folder of folders) for (const n of await readdir(folder)) found.set(n, path.join(folder, n));
  const name = pickVertical([...found.keys()], project.id);
  if (!name) throw new Error('Exporta primero el video en vertical (9:16).');
  const file = found.get(name)!;
  const info = await probe(file);
  if (info.width >= info.height) throw new Error('El último video exportado no es vertical. Expórtalo en 9:16.');
  return { file, size: (await stat(file)).size, duration: info.duration, fps: info.fps, width: info.width, height: info.height };
}

/**
 * Lo que Instagram exige a un Reel: de 3 s a 15 min, hasta 300 MB, de 23 a 60 imágenes por
 * segundo, 1920 px de ancho como mucho y hasta 25 Mbps. Devuelve los problemas (vacío = vale).
 */
export function checkVideo(v: Pick<VideoInfo, 'size' | 'duration' | 'fps' | 'width'>): string[] {
  const out: string[] = [];
  if (v.duration < 3) out.push('El video dura menos de 3 segundos: Instagram no lo acepta como Reel.');
  if (v.duration > 15 * 60) out.push('El video dura más de 15 minutos: Instagram no lo acepta como Reel.');
  if (v.size > 300 * 1024 * 1024) out.push(`El video pesa ${Math.round(v.size / 1024 / 1024)} MB y el máximo de Instagram es 300 MB. Expórtalo con calidad «alta» o «ligera».`);
  if (v.fps < 23 || v.fps > 60) out.push(`El video va a ${Math.round(v.fps)} imágenes por segundo e Instagram pide entre 23 y 60.`);
  if (v.width > 1920) out.push('El video es demasiado ancho para Instagram (máximo 1920 px).');
  if (v.duration >= 3 && (v.size * 8) / v.duration > 25_000_000) out.push('El video pesa demasiado para lo que dura (más de 25 Mbps). Expórtalo con calidad «alta» o «ligera».');
  return out;
}

/**
 * Lo que TikTok pide al video: hasta 10 minutos y 4 GB, de 23 a 60 imágenes por segundo y de 360 a
 * 4096 px de lado. Devuelve los problemas (vacío = vale).
 */
export function checkTikTok(v: Pick<VideoInfo, 'size' | 'duration' | 'fps' | 'width' | 'height'>): string[] {
  const out: string[] = [];
  if (v.duration > 10 * 60) out.push('El video dura más de 10 minutos: TikTok no lo acepta.');
  if (v.size > 4 * 1024 ** 3) out.push('El video pesa más de 4 GB, el máximo de TikTok.');
  if (v.fps < 23 || v.fps > 60) out.push(`El video va a ${Math.round(v.fps)} imágenes por segundo y TikTok pide entre 23 y 60.`);
  if (Math.min(v.width, v.height) < 360 || Math.max(v.width, v.height) > 4096) out.push('TikTok pide un video de entre 360 y 4096 px de lado.');
  return out;
}

/**
 * Ajusta el texto a los límites de Instagram: 2200 caracteres, 30 hashtags y 20 menciones.
 * Corta en un espacio para no dejar una palabra ni un hashtag a medias.
 */
export function fitCaption(text: string): { texto: string; avisos: string[] } {
  const avisos: string[] = [];
  let tags = 0, ats = 0;
  let t = String(text ?? '').replace(/\r\n?/g, '\n').trim()
    .replace(/#[\p{L}\p{N}_]+/gu, (m) => (++tags > 30 ? '' : m))
    .replace(/(^|[^\w@])@(?=[\w.]+)/g, (m, pre: string) => (++ats > 20 ? pre : m));
  if (tags > 30) { avisos.push('Instagram admite 30 hashtags: se quitaron los que sobraban.'); t = t.replace(/[ \t]{2,}/g, ' ').trim(); }
  if (ats > 20) avisos.push('Instagram admite 20 menciones: a las que sobraban se les quitó la @.');
  if (t.length > 2200) {
    let cut = t.slice(0, 2200);
    const space = /\S/.test(t[2200]) ? cut.search(/\s\S*$/) : -1;
    // Sin ningún espacio se corta tal cual, cuidando de no partir un emoji.
    cut = space > 0 ? cut.slice(0, space) : cut.replace(/[\uD800-\uDBFF]$/, '');
    t = cut.trimEnd();
    avisos.push('El texto pasaba de 2200 caracteres y se recortó.');
  }
  return { texto: t, avisos };
}

async function defaultCaption(dir: string, project: Project): Promise<string> {
  return publishText(publishPack(project, await readTranscript(dir), (await readKit(project.client))?.sector));
}

const isDone = (r?: Remote) => Boolean(r?.id || r?.state === 'publicado');
/** Ya salió de la app: publicado, o enviado como borrador a la bandeja de TikTok. */
const isSent = (r?: Remote) => isDone(r) || r?.state === 'borrador';
/** Borradores de TikTok que admite una cuenta sin publicar en 24 h. */
const TT_PENDING = 5;

/** Lo que se enseña antes de publicar: el video, la cuenta, el texto y si hay algo que lo impida. */
export async function prePublish(dir: string, red: Red, accountId?: string) {
  canPublish(red);
  const project = await readProject(dir);
  const problemas: string[] = [], avisos: string[] = [];
  let video: VideoInfo | null = null;
  try {
    video = await latestVertical(dir, project);
    problemas.push(...(red === 'tiktok' ? checkTikTok(video) : checkVideo(video)));
    if (red === 'tiktok' && video.duration > 180) avisos.push('El video dura más de 3 minutos: si tu cuenta de TikTok solo admite videos de 3 minutos, no lo podrás publicar.');
  } catch (e) { problemas.push(msg(e)); }
  let cuenta: Account | null = null;
  try { cuenta = await accountFor(project.client, red, accountId); } catch (e) { problemas.push(msg(e)); }
  // En TikTok el texto no viaja con el video: es una sugerencia para pegarla en la app de TikTok.
  const caption = red === 'tiktok' ? { texto: (await defaultCaption(dir, project)).trim(), avisos: [] } : fitCaption(await defaultCaption(dir, project));
  avisos.push(...caption.avisos);
  let cupo: { usadas: number; total?: number } | undefined;
  if (cuenta && red === 'tiktok') {
    if (cuenta.caduca && Date.parse(cuenta.caduca) <= Date.now()) problemas.push('El permiso de TikTok de esta cuenta caducó. Abre «Cuentas» y conéctala otra vez.');
    else if (cuenta.error) problemas.push(cuenta.error);
    else if (!(cuenta.refreshKey && (await envValue(cuenta.refreshKey)))) problemas.push('Esta cuenta de TikTok no tiene su permiso guardado. Abre «Cuentas» y conéctala otra vez.');
    // TikTok no dice cuántos borradores hay sin publicar: se cuentan los que la app envió en 24 h.
    const usadas = (await listEntries()).filter((e) => e.network === 'tiktok' && e.remote?.account === cuenta!.id && e.remote.state === 'borrador' && Date.now() - Date.parse(e.remote.sentAt) < DAY).length;
    cupo = { usadas, total: TT_PENDING };
    if (usadas >= TT_PENDING) avisos.push(`En las últimas 24 horas ya enviaste ${usadas} borradores a esta cuenta. TikTok admite ${TT_PENDING} sin publicar: si no publicaste los anteriores, rechazará este.`);
  } else if (cuenta) {
    if (cuenta.aviso) avisos.push(cuenta.aviso);
    const kind = cuenta.tokenKind;
    try {
      cupo = red === 'instagram' ? (await igQuota(cuenta)) ?? undefined : undefined;
      if (cupo?.total && cupo.usadas >= cupo.total) problemas.push(`Esta cuenta ya llegó al máximo de publicaciones de hoy (${cupo.usadas} de ${cupo.total}).`);
      await settle(cuenta, kind);
    } catch (e) {
      // Sin internet no se bloquea la vista previa; si el permiso ya no vale, sí.
      if (failKind(e) === 'reconectar') { await settle(cuenta, kind, msg(e)); problemas.push(msg(e)); }
    }
  }
  const done = (await listEntries()).filter((e) => e.projectId === project.id && e.network === red && isSent(e.remote)).pop();
  if (done) avisos.push(red === 'tiktok' && !isDone(done.remote) ? 'Este video ya se envió a tu bandeja de TikTok desde la app. Si sigues, llegará otro borrador.' : `Este video ya se publicó en ${RED_NAME[red]} desde la app. Si sigues, saldrá otra vez.`);
  return {
    red, archivo: video ? path.basename(video.file) : null, peso: video?.size ?? 0, duracion: video?.duration ?? 0, texto: caption.texto,
    cuenta: cuenta?.id ?? null, cuentas: (await readAccounts()).cuentas.filter((a) => a.red === red).map((a) => publicAccount(a)),
    cupo, avisos, problemas, publicado: done ? { url: done.remote?.url, fecha: done.date } : undefined, listo: problemas.length === 0,
  };
}

// --- Publicar ---
export interface PublishOpts { red: Red; cuenta?: string; texto?: string; entrada?: string; /** Publicarlo aunque ya se haya publicado antes. */ repetir?: boolean; /** Portada: milisegundo del video. */ portadaMs?: number }
/** `borrador`: en TikTok, el video quedó en la bandeja de la cuenta y falta publicarlo desde la app de TikTok. */
export type PublishResult = { url?: string; entrada: string; estado: 'publicado' | 'borrador'; cuenta: string; aviso?: string };

const STAGES: Record<IgStage, string> = {
  preparando: 'Preparando la subida…', subiendo: 'Subiendo el video a Instagram…',
  procesando: 'Instagram está procesando el video…', publicando: 'Publicando…',
};
/** Una subida anterior en esta cuenta que no consta como publicada (sea cual sea su edad: hay que preguntar cómo quedó). */
const pending = (r: Remote | undefined, account: string) => Boolean(r?.containerId && r.containerAt && r.account === account && !isDone(r));
/** …y de menos de 24 h: solo esa se puede reutilizar. */
const fresh = (r: Remote | undefined, account: string) => pending(r, account) && Date.now() - Date.parse(r!.containerAt!) < DAY;

// --- Una publicación a la vez por reel y cuenta, también entre procesos (el studio y el MCP) ---
const LOCK_MS = 3 * 3_600_000;
const lockFile = (key: string) => path.join(WORKSPACE, `publicando-${createHash('sha256').update(key).digest('hex').slice(0, 16)}.lock`);
const alive = (pid: unknown) => {
  if (!Number.isInteger(pid) || (pid as number) <= 0) return false;
  try { process.kill(pid as number, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
};

/** Crea el candado en disco. false si otro (este proceso u otro) ya lo tiene (publicando lo mismo, o renovando el permiso de TikTok). */
export async function takeLock(file: string): Promise<boolean> {
  await mkdir(WORKSPACE, { recursive: true });
  for (let i = 0; i < 2; i++) {
    try { await writeFile(file, JSON.stringify({ pid: process.pid, at: Date.now() }), { flag: 'wx' }); return true; } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
    let old: { pid?: number; at?: number } | null = null;
    try { old = JSON.parse(await readFile(file, 'utf8')); } catch { /* recién creado o dañado */ }
    const age = Date.now() - (old?.at ?? (await stat(file).catch(() => null))?.mtimeMs ?? 0);
    // Se quita solo si su proceso ya no existe o es muy viejo; uno recién creado y aún vacío se respeta.
    if (old ? alive(old.pid) && age < LOCK_MS : age < 60_000) return false;
    await rm(file, { force: true });
  }
  return false;
}

/**
 * Publica el último video vertical del reel como Reel de Instagram y lo anota en el calendario.
 * Es público y no se puede deshacer: solo se llama cuando una persona lo confirma.
 * Si un intento anterior se quedó a medias, lo retoma en vez de subir y publicar otra vez.
 */
export async function publishReel(dir: string, o: PublishOpts, onProgress?: (message: string, progress: number) => void): Promise<PublishResult> {
  canPublish(o.red);
  const project = await readProject(dir);
  const account = await accountFor(project.client, o.red, o.cuenta);
  const lock = lockFile(`${project.id}|${o.red}|${account.id}`);
  if (!(await takeLock(lock))) throw new Error('Ya se está publicando este video.');
  try {
    if (o.red === 'tiktok') return await sendTikTok(project, account, dir, o, onProgress);
    const video = await latestVertical(dir, project);
    const problems = checkVideo(video);
    if (problems.length) throw new Error(problems[0]);
    const fitted = fitCaption(o.texto?.trim() ? o.texto : await defaultCaption(dir, project));
    const caption = fitted.texto;
    // La portada tiene que caer dentro del video (Instagram rechaza una posterior al final).
    const portadaMs = o.portadaMs == null || !Number.isFinite(o.portadaMs) ? undefined : Math.min(Math.max(0, Math.round(o.portadaMs)), Math.max(0, Math.floor(video.duration * 1000) - 1));
    const mine = (await listEntries()).filter((e) => e.projectId === project.id && e.network === o.red);
    if (!o.repetir && mine.some((e) => isDone(e.remote))) throw new Error(`Este video ya se publicó en ${RED_NAME[o.red]}. Para publicarlo otra vez, confírmalo.`);
    // Un intento a medias manda sobre todo lo demás: se retoma en su misma entrada.
    const wanted = mine.find((e) => e.id === o.entrada);
    const entry = mine.find((e) => fresh(e.remote, account.id)) ?? mine.find((e) => pending(e.remote, account.id))
      ?? await ensureEntry(project.id, o.red, wanted && isDone(wanted.remote) ? undefined : o.entrada);
    const prev = pending(entry.remote, account.id) ? entry.remote! : undefined;
    const recent = fresh(entry.remote, account.id);
    let tries = recent ? prev?.tries ?? 0 : 0;
    if (tries >= 5) throw new Error('Este video ya se intentó subir varias veces hoy. Espera a mañana o revisa el archivo.');
    const firma = createHash('sha256').update([path.basename(video.file), video.size, caption, portadaMs ?? ''].join('\n')).digest('hex').slice(0, 16);
    // Sin subida previa en ESTA cuenta, se borra el rastro de otra (si no, se retomaría la subida de otra cuenta).
    const clean: Partial<Remote> = prev ? {} : { containerId: undefined, containerAt: undefined, firma: undefined, tries: undefined };
    await setRemote(entry.id, { ...clean, account: account.id, state: 'subiendo', sentAt: new Date().toISOString(), duration: video.duration, error: undefined });
    const kind = account.tokenKind;
    try {
      const stage = async (st: IgStage, progress: number) => {
        onProgress?.(STAGES[st].replace('Instagram', RED_NAME[o.red]), progress);
        if (st === 'procesando') await setRemote(entry.id, { state: 'procesando' });
      };
      const r = o.red === 'facebook' ? await fbPublish(account, { file: video.file, caption, onStage: stage }) : await igPublish(account, {
        file: video.file, caption, portadaMs,
        // Una subida de más de 24 h solo se consulta (por si ya salió); no se reutiliza.
        previo: prev ? { id: prev.containerId!, at: prev.containerAt!, igual: recent && prev.firma === firma } : undefined,
        onContainer: async (id) => { await setRemote(entry.id, { containerId: id, containerAt: new Date().toISOString(), firma, tries: ++tries }); },
        onStage: async (stage, progress) => {
          onProgress?.(STAGES[stage], progress);
          if (stage === 'procesando') await setRemote(entry.id, { state: 'procesando' });
        },
      });
      await setRemote(entry.id, { state: 'publicado', id: r.id, url: r.url, error: undefined });
      await updateEntry(entry.id, { status: 'publicado', ...localNow() });
      await settle(account, kind);
      await editAccounts((f) => { (f.porCliente[slugify(project.client ?? 'personal')] ??= {})[o.red] = account.id; });
      return { url: r.url, entrada: entry.id, estado: 'publicado', cuenta: account.usuario, aviso: [r.aviso, ...fitted.avisos].filter(Boolean).join(' ') || undefined };
    } catch (e) {
      await setRemote(entry.id, { state: 'error', error: msg(e) }).catch(() => {});
      await settle(account, kind, failKind(e) === 'reconectar' ? msg(e) : account.error).catch(() => {});
      throw e;
    }
  } finally {
    await rm(lock, { force: true }).catch(() => {});
  }
}

const TT_STAGES: Record<TtStage, string> = { preparando: 'Preparando el envío…', subiendo: 'Enviando el video a TikTok…', procesando: 'TikTok está recibiendo el video…' };

/**
 * TikTok: envía el último video vertical como borrador a la bandeja de la cuenta y lo anota en el
 * calendario como «borrador» (sigue «planificado»: falta que la persona lo publique en la app de
 * TikTok). El texto no viaja: TikTok no lo admite en los borradores.
 */
async function sendTikTok(project: Project, account: Account, dir: string, o: PublishOpts, onProgress?: (message: string, progress: number) => void): Promise<PublishResult> {
  const video = await latestVertical(dir, project);
  const problems = checkTikTok(video);
  if (problems.length) throw new Error(problems[0]);
  const mine = (await listEntries()).filter((e) => e.projectId === project.id && e.network === 'tiktok');
  if (!o.repetir && mine.some((e) => isSent(e.remote))) throw new Error('Este video ya se envió a TikTok. Para enviarlo otra vez, confírmalo.');
  // Una entrada que ya tiene su borrador no se pisa: el nuevo envío va en otra.
  const wanted = mine.find((e) => e.id === o.entrada);
  const entry = await ensureEntry(project.id, 'tiktok', wanted && isSent(wanted.remote) ? undefined : o.entrada);
  await setRemote(entry.id, { account: account.id, state: 'subiendo', sentAt: new Date().toISOString(), duration: video.duration, error: undefined, id: undefined, url: undefined, containerId: undefined, containerAt: undefined, firma: undefined, tries: undefined });
  const kind = account.tokenKind;
  try {
    const r = await ttSendDraft(account, {
      file: video.file, size: video.size,
      onPublishId: async (id) => { await setRemote(entry.id, { containerId: id, containerAt: new Date().toISOString() }); },
      onStage: async (st, progress) => {
        onProgress?.(TT_STAGES[st], progress);
        if (st === 'procesando') await setRemote(entry.id, { state: 'procesando' });
      },
    });
    if (r.estado === 'publicado') {
      await setRemote(entry.id, { state: 'publicado', error: undefined });
      await updateEntry(entry.id, { status: 'publicado', ...localNow() });
    } else await setRemote(entry.id, { state: 'borrador', error: undefined });
    await settle(account, kind);
    await editAccounts((f) => {
      (f.porCliente[slugify(project.client ?? 'personal')] ??= {}).tiktok = account.id;
      const x = f.cuentas.find((c) => c.id === account.id);
      if (x && r.caduca) x.caduca = r.caduca;
    });
    return { entrada: entry.id, estado: r.estado, cuenta: account.usuario, aviso: r.aviso };
  } catch (e) {
    await setRemote(entry.id, { state: 'error', error: msg(e) }).catch(() => {});
    await settle(account, kind, failKind(e) === 'reconectar' ? msg(e) : account.error).catch(() => {});
    throw e;
  }
}

// --- Cifras ---
export type SyncResult = { actualizadas: number; pendientes: number; errores: string[] };
const SYNC_MS = 6 * 3_600_000;

async function doSync(o: { entrada?: string; cliente?: string; force?: boolean }): Promise<SyncResult> {
  const f = await readAccounts();
  const projects = new Map((await listProjects()).map((x) => [x.project.id, x.project]));
  const now = Date.now();
  const todo = (await listEntries()).filter((e) => {
    const r = e.remote;
    if (e.network !== 'instagram' || !r?.id) return false;
    // Pedida a mano, se trae aunque tenga más de 90 días; las automáticas, solo las recientes.
    if (o.entrada) return e.id === o.entrada;
    if (now - Date.parse(r.sentAt) > 90 * DAY) return false;
    if (o.cliente && slugify(projects.get(e.projectId)?.client ?? 'personal') !== slugify(o.cliente)) return false;
    return Boolean(o.force) || !r.syncedAt || now - Date.parse(r.syncedAt) > SYNC_MS;
  });
  const out: SyncResult = { actualizadas: 0, pendientes: 0, errores: [] };
  if (o.entrada && !todo.length) out.errores.push('Esa publicación no se hizo desde la app: sus cifras se ponen a mano.');
  const skip = new Set<string>(), changed = new Set<string | undefined>();
  for (const e of todo) {
    const name = projects.get(e.projectId)?.name ?? e.projectId;
    const account = f.cuentas.find((a) => a.id === e.remote!.account);
    if (!account) { out.errores.push(`«${name}»: su cuenta ya no está conectada.`); continue; }
    if (skip.has(account.id)) continue;
    const kind = account.tokenKind;
    try {
      const m = await igMetrics(account, e.remote!.id!);
      // Sin vistas todavía no se escribe nada: guardar un 0 borraría las cifras que hubiera.
      if (m?.views) {
        await updateEntry(e.id, { metrics: { views: m.views, likes: m.likes, comments: m.comments, shares: m.shares, saves: m.saves, source: 'api' } });
        out.actualizadas++;
        changed.add(projects.get(e.projectId)?.client);
      } else out.pendientes++;
      await setRemote(e.id, { syncedAt: new Date().toISOString() });
      await settle(account, kind);
    } catch (err) {
      out.errores.push(`«${name}»: ${msg(err)}`);
      if (failKind(err) === 'reconectar') { skip.add(account.id); await settle(account, kind, msg(err)).catch(() => {}); }
      if (failKind(err) === 'espera') break;
    }
  }
  // Con cifras nuevas, la app vuelve a mirar qué le funciona a cada cliente.
  for (const c of changed) await learnFromResults(c, true).catch(() => {});
  return out;
}

// Una sincronización a la vez.
let syncLine: Promise<unknown> = Promise.resolve();

/**
 * Trae de Instagram las cifras reales de lo publicado desde la app (últimos 90 días) y las
 * guarda en el calendario. Sin `force` solo mira lo que lleva más de 6 h sin revisar.
 */
export function syncMetrics(o: { entrada?: string; cliente?: string; force?: boolean } = {}): Promise<SyncResult> {
  const next = syncLine.then(() => doSync(o));
  syncLine = next.catch(() => {});
  return next;
}

/** Trae las cifras solas: al minuto de abrir la app y luego cada 6 horas, mientras esté abierta. */
export function startMetricsTimer() {
  const tick = () => { syncMetrics().catch(() => {}); };
  setTimeout(tick, 60_000).unref?.();
  setInterval(tick, SYNC_MS).unref?.();
}
