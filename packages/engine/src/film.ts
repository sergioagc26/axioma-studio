import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { makeCancelSignal, renderMedia, renderStill, selectComposition } from '@remotion/renderer';
import { FILM_FONTS_OK, Film, parseFilm, planFilm, type FilmPlan, type FilmProps, type MotionStyle } from '@axioma/schema';
import { Cancelled, checkCancelled, currentSignal, onCancel } from './cancel.ts';
import { ffmpeg, ffprobe } from './exec.ts';
import { compileFreeScene } from './freescene.ts';
import { clientLogo, readKit } from './kit.ts';
import { llmUnload } from './llm.ts';
import { mediaDuration, normalizeMix } from './media.ts';
import { filmStyle } from './motionstyles.ts';
import { WORKSPACE, slugify } from './paths.ts';
import { getBundle, retryBrowser } from './render.ts';
import { serveFolder } from './server.ts';
import { settings } from './settings.ts';
import { buildSoundtrack } from './soundtrack.ts';
import { synthesize, type TtsProvider } from './tts.ts';

/** Cada película vive en workspace/motion-films/<id>/ con film.json, media/ y renders/. */
export const filmsDir = () => path.join(WORKSPACE, 'motion-films');
export const filmDir = (id: string) => {
  const safe = slugify(id);
  if (!safe || safe !== id) throw new Error(`Id de película inválido: «${id}».`);
  return path.join(filmsDir(), safe);
};
const filmFile = (id: string) => path.join(filmDir(id), 'film.json');
const historyDir = (id: string) => path.join(filmDir(id), 'historial');
const MAX_HISTORY = 40;

export type FilmQuality = 'borrador' | 'alta' | 'maxima' | '4k';

/** Id nuevo y libre a partir del título. */
export function newFilmId(title: string): string {
  const base = `${new Date().toISOString().slice(0, 10)}-${slugify(title).slice(0, 40) || 'motion'}`;
  let id = base;
  for (let i = 2; existsSync(path.join(filmsDir(), id)); i++) id = `${base}-${i}`;
  return id;
}

export async function readFilm(id: string): Promise<Film> {
  const f = filmFile(id);
  if (!existsSync(f)) throw Object.assign(new Error(`No existe la película «${id}». Usa listar_motion.`), { status: 404 });
  return Film.parse(JSON.parse(await readFile(f, 'utf8')));
}

/**
 * Guarda la película. Con `history` (por defecto) la versión anterior queda en historial/ para
 * poder deshacer el cambio.
 */
export async function saveFilm(film: Film, opts: { history?: boolean; label?: string } = {}): Promise<Film> {
  const dir = filmDir(film.id);
  await mkdir(path.join(dir, 'media'), { recursive: true });
  const f = filmFile(film.id);
  if (opts.history !== false && existsSync(f)) {
    await mkdir(historyDir(film.id), { recursive: true });
    const prev = await readFile(f, 'utf8');
    const stamp = `${Date.now()}`;
    await writeFile(path.join(historyDir(film.id), `${stamp}.json`), JSON.stringify({ label: opts.label ?? 'Cambio', film: JSON.parse(prev) }));
    const all = (await readdir(historyDir(film.id))).filter((x) => x.endsWith('.json')).sort();
    for (const old of all.slice(0, Math.max(0, all.length - MAX_HISTORY))) await rm(path.join(historyDir(film.id), old), { force: true });
  }
  const parsed = Film.parse({ ...film, updatedAt: new Date().toISOString() });
  await writeFile(f, JSON.stringify(parsed, null, 2));
  return parsed;
}

/** Cambios que se pueden deshacer, del más reciente al más viejo. */
export async function filmHistory(id: string): Promise<{ at: string; label: string }[]> {
  if (!existsSync(historyDir(id))) return [];
  const files = (await readdir(historyDir(id))).filter((x) => x.endsWith('.json')).sort().reverse();
  return Promise.all(files.map(async (f) => ({ at: new Date(Number(f.replace('.json', ''))).toISOString(), label: (JSON.parse(await readFile(path.join(historyDir(id), f), 'utf8')) as { label?: string }).label ?? 'Cambio' })));
}

/** Deshace el último cambio. Devuelve la película restaurada y qué se deshizo. */
export async function undoFilm(id: string): Promise<{ film: Film; undone: string }> {
  const files = existsSync(historyDir(id)) ? (await readdir(historyDir(id))).filter((x) => x.endsWith('.json')).sort() : [];
  const last = files.at(-1);
  if (!last) throw new Error('No hay cambios para deshacer.');
  const snap = JSON.parse(await readFile(path.join(historyDir(id), last), 'utf8')) as { label?: string; film: unknown };
  const film = await saveFilm(Film.parse(snap.film), { history: false });
  await rm(path.join(historyDir(id), last), { force: true });
  return { film, undone: snap.label ?? 'Cambio' };
}

export interface FilmSummary { id: string; title: string; scenes: number; style: string; format: string; client?: string; updatedAt: string; lastRender?: string; score?: number; dir: string }

/** Películas creadas, las más recientes primero. */
export async function listFilms(): Promise<FilmSummary[]> {
  if (!existsSync(filmsDir())) return [];
  const out: FilmSummary[] = [];
  for (const d of await readdir(filmsDir())) {
    const f = path.join(filmsDir(), d, 'film.json');
    if (!existsSync(f)) continue;
    try {
      const film = Film.parse(JSON.parse(await readFile(f, 'utf8')));
      const last = await lastFilmRender(film.id);
      out.push({ id: film.id, title: film.title, scenes: film.scenes.length, style: film.style, format: film.format, client: film.client, updatedAt: film.updatedAt, lastRender: last?.file, score: film.score?.total, dir: path.join(filmsDir(), d) });
    } catch { /* película dañada: se salta */ }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** Copia una foto, captura, video o logo a media/ y (opcional) lo pone en una escena. */
export async function attachFilmMedia(id: string, file: string, opts: { scene?: number | string; field?: 'image' | 'video' | 'images' | 'logo' } = {}): Promise<{ film: Film; rel: string }> {
  if (!existsSync(file)) throw new Error(`No existe el archivo ${file}.`);
  const ext = path.extname(file).toLowerCase();
  const isVideo = /^\.(mp4|mov|m4v|webm)$/.test(ext);
  if (!isVideo && !/^\.(png|jpe?g|webp|gif|svg)$/.test(ext)) throw new Error('Solo fotos (PNG, JPG, WEBP, SVG) o videos (MP4, MOV, WEBM).');
  const film = await readFilm(id);
  const name = `${slugify(path.basename(file, ext)).slice(0, 40) || 'archivo'}-${createHash('md5').update(file + Date.now()).digest('hex').slice(0, 6)}${ext}`;
  const rel = `media/${name}`;
  await mkdir(path.join(filmDir(id), 'media'), { recursive: true });
  await copyFile(file, path.join(filmDir(id), rel));
  const field = opts.field ?? (isVideo ? 'video' : 'image');
  if (field === 'logo') film.brand.logo = rel;
  else if (opts.scene != null) {
    const sc = typeof opts.scene === 'number' ? film.scenes[opts.scene] : film.scenes.find((s) => s.id === opts.scene);
    if (!sc) throw new Error(`No existe la escena ${opts.scene}.`);
    if (field === 'images') sc.images = [...(sc.images ?? []), rel].slice(-8);
    else if (field === 'video') sc.video = rel;
    else sc.image = rel;
  }
  return { film: await saveFilm(film, { label: field === 'logo' ? 'Logo' : 'Imagen nueva' }), rel };
}

/**
 * Toma los colores, letras y logo del kit de la marca (y su plantilla, si tiene).
 * No guarda: devuelve la película cambiada.
 */
export async function applyClientKit(film: Film, client?: string): Promise<Film> {
  if (!client) return film;
  const kit = await readKit(client);
  const out: Film = structuredClone({ ...film, client });
  if (!kit) return out;
  out.brand.name ??= kit.name;
  out.styleOverride = { ...out.styleOverride, colors: { ...out.styleOverride.colors, primary: kit.colors.primary, secondary: kit.colors.secondary } };
  const fonts = { ...(FILM_FONTS_OK(kit.fonts.heading) ? { heading: kit.fonts.heading } : {}), ...(FILM_FONTS_OK(kit.fonts.body) ? { body: kit.fonts.body } : {}) };
  if (Object.keys(fonts).length) out.styleOverride.fonts = { ...out.styleOverride.fonts, ...fonts };
  const logo = await clientLogo(client);
  if (logo && !out.brand.logo) {
    const rel = `media/logo-marca${path.extname(logo)}`;
    await mkdir(path.join(filmDir(out.id), 'media'), { recursive: true });
    await copyFile(logo, path.join(filmDir(out.id), rel));
    out.brand.logo = rel;
  }
  const { applyTemplateTo } = await import('./brandtemplate.ts');
  return applyTemplateTo(out, kit);
}

/** Crea la película (guion ya hecho o parecido) y la guarda. */
export async function createFilm(raw: unknown, opts: { client?: string } = {}): Promise<Film> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const title = String(r.title ?? 'Motion graphics');
  let film = parseFilm({ ...r, id: newFilmId(title), client: opts.client ?? r.client });
  await mkdir(path.join(filmDir(film.id), 'media'), { recursive: true });
  film = await applyClientKit(film, film.client);
  return saveFilm(film, { history: false });
}

// ---------- Voz en off ----------

/** Genera (o reutiliza) la voz de cada escena que tenga texto de voz. */
export async function prepareFilmVoice(film: Film, onProgress: (m: string) => void = () => {}): Promise<{ seconds: Record<string, number>; files: Record<string, string> }> {
  const seconds: Record<string, number> = {};
  const files: Record<string, string> = {};
  if (!film.voice.enabled) return { seconds, files };
  const dir = filmDir(film.id);
  const lines = film.scenes.filter((s) => s.voice?.trim());
  for (const [i, s] of lines.entries()) {
    const key = createHash('md5').update(`${s.voice}|${film.voice.provider ?? ''}|${film.voice.voice ?? ''}`).digest('hex').slice(0, 10);
    const rel = `media/voz/${s.id}-${key}.wav`;
    const abs = path.join(dir, rel);
    if (!existsSync(abs)) {
      onProgress(`Voz en off ${i + 1} de ${lines.length}…`);
      await synthesize(s.voice!, abs, { provider: film.voice.provider as TtsProvider | undefined, voice: film.voice.voice });
    }
    files[s.id] = abs;
    seconds[s.id] = await mediaDuration(abs);
  }
  return { seconds, files };
}

/** Estilo, voz y reparto de cuadros de la película. */
export async function filmPlan(film: Film, opts: { voice?: boolean; onProgress?: (m: string) => void } = {}): Promise<{ style: MotionStyle; plan: FilmPlan; voice: { seconds: Record<string, number>; files: Record<string, string> } }> {
  const style = await filmStyle(film);
  const voice = opts.voice === false ? { seconds: {}, files: {} } : await prepareFilmVoice(film, opts.onProgress);
  return { style, plan: planFilm(film, style, voice.seconds), voice };
}

/** Escribe banda.wav (música, efectos y voz) con los mismos cuadros de la imagen. */
export async function buildFilmAudio(film: Film, plan: FilmPlan, style: MotionStyle, voiceFiles: Record<string, string>): Promise<string> {
  const out = path.join(filmDir(film.id), 'media', 'banda.wav');
  await buildSoundtrack({
    seconds: plan.durationInFrames / plan.fps,
    fps: plan.fps,
    bpm: plan.bpm,
    mood: film.music.mood ?? style.mood,
    seed: film.music.seed,
    cues: plan.cues,
    voices: plan.scenes.filter((p) => voiceFiles[p.id]).map((p) => ({ frame: p.from + Math.round(plan.fps * 0.15), file: voiceFiles[p.id] })),
    musicFile: film.music.file ? path.join(filmDir(film.id), film.music.file) : undefined,
    musicVolume: film.music.volume,
    noMusic: film.music.off,
    out,
  });
  return out;
}

/** Compila de nuevo las escenas libres (nunca se confía en lo guardado). */
async function freshFree(film: Film): Promise<Film> {
  const out = structuredClone(film);
  for (const s of out.scenes) {
    if (s.kind !== 'libre') continue;
    try {
      s.compiled = s.code ? await compileFreeScene(s.code) : undefined;
    } catch {
      s.compiled = undefined; // se dibuja el título en su lugar
    }
  }
  return out;
}

/** Props listas para la composición «Film», con las URLs del servidor local. */
export async function filmProps(film: Film, url: (rel: string) => string, opts: { voice?: boolean; audio?: boolean; onProgress?: (m: string) => void } = {}): Promise<FilmProps> {
  const { style, plan, voice } = await filmPlan(film, opts);
  const media: Record<string, string> = {};
  for (const s of film.scenes) for (const rel of [s.image, s.video, ...(s.images ?? [])]) if (rel && existsSync(path.join(filmDir(film.id), rel))) media[rel] = url(rel);
  let audioSrc: string | undefined;
  if (opts.audio !== false) {
    opts.onProgress?.('Sintetizando la música y los efectos…');
    await buildFilmAudio(film, plan, style, voice.files);
    audioSrc = url('media/banda.wav');
  }
  const logo = film.brand.logo && existsSync(path.join(filmDir(film.id), film.brand.logo)) ? url(film.brand.logo) : undefined;
  return { film: await freshFree(film), style, plan, media, audioSrc, logoSrc: logo };
}

const concurrency = (uhd: boolean) => settings().renderProcesos
  ? Math.max(1, Math.min(settings().renderProcesos!, uhd ? 4 : 16))
  : Math.max(1, Math.min(uhd ? 3 : 8, Math.floor(os.cpus().length / 2), Math.max(2, Math.floor(os.totalmem() / 2 ** 30 / (uhd ? 8 : 4)))));

/** Exporta a MP4. borrador = mitad de tamaño y rápido; alta; máxima; 4k = doble de tamaño. */
export async function renderFilm(id: string, opts: { quality?: FilmQuality; out?: string; onProgress?: (p: number, msg?: string) => void } = {}): Promise<{ out: string; seconds: number; width: number; height: number }> {
  const film = await readFilm(id);
  const dir = filmDir(id);
  const quality = opts.quality ?? 'alta';
  await llmUnload().catch(() => {});
  const server = await serveFolder(dir);
  try {
    const props = await filmProps(film, server.url, { onProgress: (m) => opts.onProgress?.(0.02, m) });
    const serveUrl = await getBundle();
    const scale = quality === 'borrador' ? 0.5 : quality === '4k' ? 2 : 1;
    const composition = await retryBrowser(() => selectComposition({ serveUrl, id: 'Film', inputProps: props, timeoutInMilliseconds: 120_000 }));
    const crf = { borrador: 26, alta: 17, maxima: 12, '4k': 15 }[quality];
    await mkdir(path.join(dir, 'renders'), { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const out = opts.out ?? path.join(dir, 'renders', `${id}-${quality}-${stamp}.mp4`);
    const raw = out.replace(/\.mp4$/i, '') + '.sin-nivelar.mp4';
    checkCancelled();
    const { cancelSignal, cancel } = makeCancelSignal();
    const off = onCancel(cancel);
    try {
      await retryBrowser(() => renderMedia({
        cancelSignal, serveUrl, composition, inputProps: props, codec: 'h264', crf, pixelFormat: 'yuv420p', audioBitrate: '256k' as never,
        scale, outputLocation: raw, timeoutInMilliseconds: 120_000, concurrency: concurrency(scale > 1),
        onProgress: ({ progress }) => opts.onProgress?.(0.05 + progress * 0.9, 'Dibujando los cuadros…'),
      }));
    } catch (e) {
      if (currentSignal()?.aborted) { await rm(raw, { force: true }).catch(() => {}); throw new Cancelled(); }
      throw e;
    } finally { off(); }
    try {
      await normalizeMix(raw, out, -14, '256k');
      await rm(raw, { force: true });
    } catch {
      await rename(raw, out);
    }
    await writeFile(path.join(dir, 'renders', 'ultimo.json'), JSON.stringify({ file: path.relative(dir, out).split(path.sep).join('/'), path: out, at: new Date().toISOString(), quality, filmUpdatedAt: film.updatedAt }, null, 2));
    opts.onProgress?.(1, 'Listo');
    return { out, seconds: props.plan.durationInFrames / props.plan.fps, width: Math.round(props.plan.width * scale), height: Math.round(props.plan.height * scale) };
  } finally {
    await server.close();
  }
}

/** Última exportación de la película. */
export async function lastFilmRender(id: string): Promise<{ file: string; path: string; at: string; quality?: string; stale: boolean } | null> {
  const f = path.join(filmDir(id), 'renders', 'ultimo.json');
  if (!existsSync(f)) return null;
  try {
    const r = JSON.parse(await readFile(f, 'utf8')) as { file: string; path: string; at: string; quality?: string; filmUpdatedAt?: string };
    if (!existsSync(r.path)) return null;
    const film = await readFilm(id);
    return { ...r, stale: r.filmUpdatedAt ? r.filmUpdatedAt !== film.updatedAt : false };
  } catch {
    return null;
  }
}

/** Une varias imágenes en una hoja (cuadrícula). */
async function tile(images: string[], out: string, cols: number): Promise<string> {
  const rows = Math.ceil(images.length / cols);
  const list = path.join(path.dirname(out), `.tile-${Date.now()}`);
  await mkdir(list, { recursive: true });
  try {
    for (const [i, img] of images.entries()) await copyFile(img, path.join(list, `${String(i).padStart(3, '0')}.jpg`));
    await ffmpeg(['-i', path.join(list, '%03d.jpg'), '-vf', `tile=${cols}x${rows}:padding=8:margin=8:color=0x222222`, '-frames:v', '1', '-q:v', '4', out]);
  } finally {
    await rm(list, { recursive: true, force: true });
  }
  return out;
}

/**
 * Hoja con un cuadro por escena (antes de exportar, sin audio). Se toma cada escena cuando ya
 * terminó de armarse (al 75 %). Devuelve la ruta del JPG.
 */
export async function filmPreviewSheet(id: string, opts: { at?: number } = {}): Promise<{ sheet: string; frames: number[] }> {
  const film = await readFilm(id);
  const dir = filmDir(id);
  const server = await serveFolder(dir);
  const tmp = path.join(dir, 'renders', '.vista');
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp, { recursive: true });
  try {
    const props = await filmProps(film, server.url, { audio: false });
    const serveUrl = await getBundle();
    const composition = await retryBrowser(() => selectComposition({ serveUrl, id: 'Film', inputProps: props, timeoutInMilliseconds: 120_000 }));
    const frames = props.plan.scenes.map((p) => p.from + Math.min(p.durationInFrames - 1, Math.round(p.durationInFrames * (opts.at ?? 0.75))));
    const files: string[] = [];
    for (const [i, frame] of frames.entries()) {
      checkCancelled();
      const f = path.join(tmp, `${String(i).padStart(3, '0')}.jpg`);
      await retryBrowser(() => renderStill({ serveUrl, composition, inputProps: props, frame, output: f, imageFormat: 'jpeg', jpegQuality: 80, scale: props.plan.width > props.plan.height ? 0.22 : 0.3, timeoutInMilliseconds: 120_000 }));
      files.push(f);
    }
    const sheet = path.join(dir, 'renders', 'vista.jpg');
    await tile(files, sheet, Math.min(files.length, props.plan.width > props.plan.height ? 4 : 6));
    return { sheet, frames };
  } finally {
    await rm(tmp, { recursive: true, force: true });
    await server.close();
  }
}

/** Fotogramas repartidos de un MP4 exportado, en una hoja. */
export async function videoFramesSheet(video: string, opts: { count?: number; out?: string } = {}): Promise<string> {
  if (!existsSync(video)) throw new Error(`No existe el video ${video}.`);
  const count = Math.max(4, Math.min(30, opts.count ?? 12));
  const dur = await mediaDuration(video);
  const out = opts.out ?? video.replace(/\.mp4$/i, '') + '-fotogramas.jpg';
  const tmp = path.join(path.dirname(out), `.fotogramas-${Date.now()}`);
  await mkdir(tmp, { recursive: true });
  try {
    const files: string[] = [];
    for (let i = 0; i < count; i++) {
      const t = Math.min(dur - 0.05, (dur * (i + 0.5)) / count);
      const f = path.join(tmp, `${i}.jpg`);
      await ffmpeg(['-ss', t.toFixed(3), '-i', video, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '4', f]);
      files.push(f);
    }
    return await tile(files, out, Math.min(6, count));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

async function videoInfo(file: string): Promise<{ width: number; height: number; fps: number; audio: boolean; duration: number }> {
  const r = await ffprobe(['-show_entries', 'stream=codec_type,width,height,r_frame_rate:format=duration', '-of', 'json', file]);
  const j = JSON.parse(r.stdout) as { streams: { codec_type: string; width?: number; height?: number; r_frame_rate?: string }[]; format: { duration?: string } };
  const v = j.streams.find((s) => s.codec_type === 'video');
  if (!v?.width || !v.height) throw new Error(`${path.basename(file)} no tiene imagen.`);
  const [a, b] = (v.r_frame_rate ?? '30/1').split('/').map(Number);
  return { width: v.width, height: v.height, fps: Math.round((a / (b || 1)) * 100) / 100 || 30, audio: j.streams.some((s) => s.codec_type === 'audio'), duration: Number(j.format.duration) || 0 };
}

/**
 * Pone el motion graphics como apertura o cierre de un video ya exportado. El motion se ajusta
 * al tamaño del video (con relleno del color de fondo si la forma no coincide).
 */
export async function joinFilmWithVideo(video: string, motion: string, opts: { position?: 'apertura' | 'cierre'; out?: string; pad?: string } = {}): Promise<string> {
  const [v, m] = await Promise.all([videoInfo(video), videoInfo(motion)]);
  const out = opts.out ?? video.replace(/\.mp4$/i, '') + `-con-motion-${opts.position === 'cierre' ? 'cierre' : 'apertura'}.mp4`;
  const pad = (opts.pad ?? '#000000').replace('#', '0x');
  const fit = (i: number) => `[${i}:v]scale=${v.width}:${v.height}:force_original_aspect_ratio=decrease,pad=${v.width}:${v.height}:(ow-iw)/2:(oh-ih)/2:color=${pad},setsar=1,fps=${v.fps},format=yuv420p[v${i}]`;
  const aud = (i: number, info: typeof v) => (info.audio ? `[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]` : `anullsrc=r=48000:cl=stereo,atrim=duration=${info.duration.toFixed(3)}[a${i}]`);
  const first = opts.position === 'cierre' ? 0 : 1; // índice que va primero (0 = video, 1 = motion)
  const second = 1 - first;
  const filter = [fit(0), fit(1), aud(0, v), aud(1, m), `[v${first}][a${first}][v${second}][a${second}]concat=n=2:v=1:a=1[v][a]`].join(';');
  await ffmpeg(['-i', video, '-i', motion, '-filter_complex', filter, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', out]);
  return out;
}

/** Tamaño en MB (para avisar antes de enviar). */
export async function fileMb(file: string): Promise<number> {
  return Math.round(((await stat(file)).size / 1048576) * 10) / 10;
}
