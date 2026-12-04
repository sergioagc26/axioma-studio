import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { run } from './exec.ts';
import { WORKSPACE, slugify } from './paths.ts';
import { YTDLP, downloadError, downloadReference, igAuthArgs, linkKind, spoken, type RefSource } from './refsource.ts';

/**
 * Radar de virales: lee los videos públicos de un perfil (TikTok, YouTube, Instagram con tu sesión),
 * los ordena por vistas, likes, comentarios… o por «puntaje viral» (cuántas veces superó lo normal
 * de ese creador), y los exporta a Excel / Google Sheets. Solo lee: no publica ni interactúa.
 */

export interface RadarPost {
  url: string;
  titulo?: string;
  /** AAAA-MM-DD */
  fecha?: string;
  /** Segundos desde 1970 (para ordenar y filtrar). */
  ts?: number;
  vistas?: number;
  likes?: number;
  comentarios?: number;
  compartidos?: number;
  /** Segundos. */
  duracion?: number;
  fijado?: boolean;
  /** Vistas ÷ la mediana del creador. 3 = triplicó lo normal. */
  puntaje?: number;
  insignia?: string;
}

export const RADAR_ORDERS = ['puntaje', 'vistas', 'likes', 'comentarios', 'compartidos', 'recientes', 'antiguos'] as const;
export type RadarOrder = (typeof RADAR_ORDERS)[number];

export interface RadarResult {
  perfil: string;
  plataforma: string;
  url: string;
  seguidores?: number;
  leidos: number;
  /** Mediana de vistas que se usó como «lo normal» del creador. */
  base?: number;
  orden: RadarOrder;
  aviso?: string;
  posts: RadarPost[];
  creado: string;
}

const DAY = 86_400;
/** Cuántas publicaciones recientes forman «lo normal» del creador. */
export const BASELINE_POSTS = 25;
/** Las publicaciones más nuevas que esto todavía están creciendo: no cuentan para la base. */
export const BASELINE_MIN_AGE_DAYS = 3;
const MIN_BASELINE = 5;

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function median(values: number[]): number | undefined {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return undefined;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

export function badge(score?: number): string | undefined {
  if (score === undefined) return undefined;
  return score >= 2 ? `viral ${Math.floor(score)}×` : undefined;
}

/**
 * Puntaje viral = vistas ÷ mediana de vistas de las últimas 25 publicaciones del creador
 * (sin las fijadas ni las de menos de 3 días, que aún están creciendo).
 */
export function outlierScores(posts: RadarPost[], nowSec = Date.now() / 1000): { posts: RadarPost[]; base?: number; aviso?: string } {
  const recent = [...posts].sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0));
  const eligible = recent
    .filter((p) => !p.fijado && p.vistas !== undefined && (p.ts === undefined || nowSec - p.ts >= BASELINE_MIN_AGE_DAYS * DAY))
    .slice(0, BASELINE_POSTS);
  const base = eligible.length >= MIN_BASELINE ? median(eligible.map((p) => p.vistas!)) : undefined;
  if (!base) {
    return {
      posts: posts.map((p) => ({ ...p, puntaje: undefined, insignia: undefined })),
      aviso: `Hay muy pocas publicaciones con vistas (se necesitan ${MIN_BASELINE} de más de ${BASELINE_MIN_AGE_DAYS} días) para calcular el puntaje viral: se ordena por vistas.`,
    };
  }
  return {
    base,
    posts: posts.map((p) => {
      const puntaje = p.vistas === undefined ? undefined : Math.round((p.vistas / base) * 10) / 10;
      return { ...p, puntaje, insignia: badge(puntaje) };
    }),
  };
}

export function sortPosts(posts: RadarPost[], orden: RadarOrder): RadarPost[] {
  const key: Record<RadarOrder, (p: RadarPost) => number> = {
    puntaje: (p) => p.puntaje ?? -1,
    vistas: (p) => p.vistas ?? -1,
    likes: (p) => p.likes ?? -1,
    comentarios: (p) => p.comentarios ?? -1,
    compartidos: (p) => p.compartidos ?? -1,
    recientes: (p) => p.ts ?? 0,
    antiguos: (p) => -(p.ts ?? Number.MAX_SAFE_INTEGER),
  };
  return [...posts].sort((a, b) => key[orden](b) - key[orden](a));
}

/** Convierte una entrada de yt-dlp en una publicación del radar. */
export function postFromEntry(e: Record<string, unknown>): RadarPost | null {
  const url = String(e.webpage_url ?? e.url ?? '');
  if (!/^https?:/.test(url)) return null;
  let ts = num(e.timestamp) ?? num(e.release_timestamp);
  const ud = typeof e.upload_date === 'string' && /^\d{8}$/.test(e.upload_date) ? e.upload_date : undefined;
  if (ts === undefined && ud) ts = Date.UTC(+ud.slice(0, 4), +ud.slice(4, 6) - 1, +ud.slice(6, 8)) / 1000;
  const fecha = ts !== undefined ? new Date(ts * 1000).toISOString().slice(0, 10) : undefined;
  const titulo = String(e.title ?? e.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || undefined;
  return {
    url, titulo, fecha, ts,
    vistas: num(e.view_count), likes: num(e.like_count), comentarios: num(e.comment_count),
    compartidos: num(e.repost_count) ?? num(e.share_count), duracion: num(e.duration),
    fijado: e.is_pinned === true || e.pinned === true ? true : undefined,
  };
}

/** Filtra por fechas (AAAA-MM-DD, ambas incluidas). Las publicaciones sin fecha se quedan. */
export function filterDates(posts: RadarPost[], desde?: string, hasta?: string): RadarPost[] {
  return posts.filter((p) => !p.fecha || ((!desde || p.fecha >= desde) && (!hasta || p.fecha <= hasta)));
}

/** Lee un perfil y arma el radar. */
export async function radarProfile(url: string, opts: { max?: number; orden?: RadarOrder; desde?: string; hasta?: string } = {}): Promise<RadarResult> {
  const kind = linkKind(url);
  if (!kind) throw new Error('Pega un link completo, que empiece por https://');
  if (!kind.profile) throw new Error('Ese link no es de un perfil. Pega el de un perfil (tiktok.com/@cuenta, youtube.com/@canal/shorts o instagram.com/cuenta).');
  const max = Math.min(Math.max(opts.max ?? 40, 5), 300);
  const auth = await igAuthArgs(kind.platform);
  let data: Record<string, unknown>;
  try {
    const { stdout } = await run(YTDLP, ['--flat-playlist', '--playlist-end', String(max), '--no-warnings', '-J', ...auth, kind.url], { quiet: true });
    data = JSON.parse(stdout);
  } catch (e) { throw downloadError(e, kind.platform, true, auth.length > 0); }
  const entries = (Array.isArray(data.entries) ? data.entries : []) as Record<string, unknown>[];
  const all = entries.map(postFromEntry).filter((p): p is RadarPost => !!p);
  if (!all.length) throw downloadError(new Error('login'), kind.platform, true, auth.length > 0);
  const scored = outlierScores(all);
  const inRange = filterDates(scored.posts, opts.desde, opts.hasta);
  const orden = opts.orden ?? 'puntaje';
  const efectivo: RadarOrder = orden === 'puntaje' && !scored.base ? 'vistas' : orden;
  const avisos = [scored.aviso];
  if (all.every((p) => !p.ts)) avisos.push('Esta red no entregó las fechas en la lista rápida: no se pueden filtrar por fecha ni descartar las publicaciones de menos de 3 días.');
  if (all.every((p) => p.likes === undefined)) avisos.push('Esta red solo entregó las vistas en la lista rápida (sin likes ni comentarios).');
  const perfil = String(data.uploader ?? data.channel ?? data.uploader_id ?? data.title ?? kind.url.split('/').filter(Boolean).pop() ?? 'perfil');
  return {
    perfil, plataforma: kind.platform, url: kind.url,
    seguidores: num(data.channel_follower_count),
    leidos: all.length, base: scored.base, orden: efectivo,
    aviso: avisos.filter(Boolean).join(' ') || undefined,
    posts: sortPosts(inRange, efectivo),
    creado: new Date().toISOString(),
  };
}

const CSV_COLUMNS: [keyof RadarPost, string][] = [
  ['url', 'Link'], ['fecha', 'Fecha'], ['vistas', 'Vistas'], ['likes', 'Likes'], ['comentarios', 'Comentarios'],
  ['compartidos', 'Compartidos'], ['puntaje', 'Puntaje viral'], ['insignia', 'Insignia'], ['duracion', 'Duración (s)'], ['titulo', 'Texto'],
];

/** CSV con «;» y BOM: abre bien en Excel en español y en Google Sheets. */
export function toCsv(posts: RadarPost[]): string {
  const cell = (v: unknown) => {
    if (v === undefined || v === null) return '';
    const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v);
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [CSV_COLUMNS.map(([, h]) => h).join(';'), ...posts.map((p) => CSV_COLUMNS.map(([k]) => cell(p[k])).join(';'))];
  return `﻿${rows.join('\r\n')}\r\n`;
}

export const RADAR_DIR = path.join(WORKSPACE, 'radar');

/** Guarda el radar en workspace/radar como CSV (Excel/Sheets) y JSON. */
export async function saveRadar(r: RadarResult): Promise<{ csv: string; json: string }> {
  await mkdir(RADAR_DIR, { recursive: true });
  const stamp = r.creado.slice(0, 16).replace(/[:T]/g, '-');
  const base = path.join(RADAR_DIR, `${slugify(`${r.plataforma}-${r.perfil}`)}-${stamp}`);
  await writeFile(`${base}.csv`, toCsv(r.posts));
  await writeFile(`${base}.json`, JSON.stringify(r, null, 2));
  return { csv: `${base}.csv`, json: `${base}.json` };
}

/** Texto corto para el chat. */
export function radarText(r: RadarResult, top = 10): string {
  const n = (v?: number) => (v === undefined ? '—' : v >= 1e6 ? `${(v / 1e6).toFixed(1)} M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)} mil` : String(v));
  const head = `${r.perfil} (${r.plataforma}) · ${r.leidos} publicaciones leídas${r.seguidores ? ` · ${n(r.seguidores)} seguidores` : ''}${r.base ? ` · lo normal: ${n(r.base)} vistas` : ''} · orden: ${r.orden}`;
  const lines = r.posts.slice(0, top).map((p, i) => `${i + 1}. ${p.insignia ? `[${p.insignia}] ` : ''}${n(p.vistas)} vistas${p.likes !== undefined ? ` · ${n(p.likes)} likes` : ''}${p.comentarios !== undefined ? ` · ${n(p.comentarios)} coment.` : ''}${p.puntaje !== undefined ? ` · ${p.puntaje}×` : ''}${p.fecha ? ` · ${p.fecha}` : ''}\n   ${p.titulo?.slice(0, 90) ?? ''}\n   ${p.url}`);
  return [head, r.aviso ? `Aviso: ${r.aviso}` : '', ...lines].filter(Boolean).join('\n');
}

// ─── Ideas guardadas ────────────────────────────────────────────────────────────

export const IDEAS_DIR = path.join(WORKSPACE, 'ideas-guardadas');

export interface SavedIdea {
  id: string;
  dir: string;
  video?: string;
  source: RefSource;
  transcripcion?: string;
  nota?: string;
  guardada: string;
}

/** Baja un video con su información (y su transcripción) al disco: se conserva aunque el creador lo borre. */
export async function saveIdea(url: string, opts: { nota?: string; transcribir?: boolean } = {}): Promise<SavedIdea> {
  const kind = linkKind(url);
  const id = `${new Date().toISOString().slice(0, 10)}-${slugify(`${kind?.platform ?? 'web'}-${url.split('/').filter(Boolean).pop() ?? 'video'}`).slice(0, 60)}`;
  const dir = path.join(IDEAS_DIR, id);
  const { file, source } = await downloadReference(url, dir);
  const transcripcion = opts.transcribir === false ? undefined : await spoken(file, dir);
  const idea: SavedIdea = { id, dir, video: file, source, transcripcion, nota: opts.nota, guardada: new Date().toISOString() };
  await writeFile(path.join(dir, 'idea.json'), JSON.stringify(idea, null, 2));
  if (transcripcion) await writeFile(path.join(dir, 'transcripcion.txt'), `${transcripcion}\n`);
  return idea;
}

export async function listIdeas(): Promise<SavedIdea[]> {
  if (!existsSync(IDEAS_DIR)) return [];
  const out: SavedIdea[] = [];
  for (const d of await readdir(IDEAS_DIR)) {
    const f = path.join(IDEAS_DIR, d, 'idea.json');
    if (existsSync(f)) out.push(JSON.parse(await readFile(f, 'utf8')));
  }
  return out.sort((a, b) => b.guardada.localeCompare(a.guardada));
}

/** Transcribe lo que se dice en una publicación (sin guardarla). */
export async function transcribePost(url: string, tmp: string): Promise<{ source: RefSource; texto?: string }> {
  const { file, source } = await downloadReference(url, tmp);
  return { source, texto: await spoken(file, tmp) };
}
