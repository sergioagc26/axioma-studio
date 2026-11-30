import { existsSync } from 'node:fs';
import { FILM_FORMATS, MOOD_BPM, MOTION_STYLES, SCENE_GROUPS, SCENE_INFO, readingSeconds, sceneWords, type Film, type FilmPlan, type MotionStyle } from '@axioma/schema';
import { ffmpeg, ffprobe } from './exec.ts';

/**
 * Norma de dirección de los motion graphics y control de calidad: una nota de 1 a 10 por
 * categoría. Con menos de 8 en total (o alguna categoría bajo 6) no se entrega.
 */
export const DIRECTOR_SHORT = [
  'Norma de dirección:',
  '1. Gancho en el primer segundo: la primera escena dice de qué va (portada, cinetica o titular).',
  '2. Una idea por escena. Títulos de máx. 7 palabras; nada que no alcance a leerse.',
  '3. Ritmo: escenas de 1,5 a 4 s; cambia el tipo de escena (no tres iguales seguidas).',
  '4. Datos solo reales; lo inventado sale marcado como «Ejemplo».',
  '5. Cierra siempre con una llamada a la acción clara (cta) o el logo.',
  '6. Los textos nunca tapan caras ni productos: van en la franja libre.',
].join('\n');

export const PASS_SCORE = 8;

/** Guía completa (la lee Claude antes de crear: herramienta guia_motion). */
export function motionGuide(): string {
  const kinds = Object.entries(SCENE_GROUPS).map(([g, ks]) => `**${g}**\n${ks.map((k) => `- \`${k}\`: ${SCENE_INFO[k as keyof typeof SCENE_INFO]}`).join('\n')}`).join('\n\n');
  const styles = Object.values(MOTION_STYLES).map((s) => `- \`${s.id}\` (${s.name}): ${s.fonts.heading} + ${s.fonts.body}, fondos ${s.backgrounds.join('/')}, música ${s.mood} (${MOOD_BPM[s.mood]} BPM)`).join('\n');
  return [
    '# Guía de motion graphics (Axioma Studio)',
    'Un video es una «película»: un guion JSON de 1 a 30 escenas que se guarda en workspace/motion-films/<id>/film.json. Remotion lo dibuja y la música y los efectos se sintetizan con los mismos cuadros.',
    '',
    DIRECTOR_SHORT,
    '',
    '## Flujo obligatorio',
    '1. crear_motion (con una idea o con el guion JSON) → 2. vista_motion (mira la hoja) → 3. corregir con editar_motion → 4. renderizar_motion → 5. fotogramas_motion → 6. evaluar_motion: con menos de 8 NO se entrega; corrige y repite.',
    '',
    '## Escenas (21)',
    kinds,
    '',
    'Campos de cada escena: kind, title, subtitle, text, items, items2, value, prefix, suffix, data [{label, value}], price, oldPrice, cta, image, images, video, device, background, transition, duration (s, opcional), voice (texto de la voz en off), code (solo libre), example (true si los datos son de ejemplo).',
    '',
    '## Estilos (8, más los propios guardados)',
    styles,
    '',
    `## Formatos\n${Object.entries(FILM_FORMATS).map(([k, f]) => `- ${k}: ${f.width}x${f.height} (${f.name})`).join('\n')}\nA 30 o 60 cuadros; exportación borrador, alta, máxima o 4K.`,
    '',
    '## Movimiento',
    'Transiciones: fundido, deslizar, barrido, giro, reloj, iris, zoom, latigazo, golpe, persiana, corte.',
    'Fondos: aurora, malla, rejilla, particulas, rayos, ondas, formas, liso, degradado.',
    'Acabados (finish): leaks (destellos), beatCuts (cortes al compás), grain, vignette, motionBlur.',
    '',
    '## Sonido',
    'Música sintetizada según el ambiente (energico 124, tech 112, inspirador 96, elegante 76 BPM) y efectos (pop, impacto, barrido, campana, subida). music.file para una pista propia; music.off para quitarla. Voz en off: voice.enabled y el texto en cada escena (voice).',
    '',
    '## Escena libre',
    'kind "libre" con `code`: TSX que define `function Escena({ frame, fps, dur, width, height, u, colors, fonts, title, text, items })` y devuelve etiquetas div/span/svg. Tiene interpolate, spring, Easing y random(semilla). No puede usar red, disco, eval, import, this ni imágenes externas. Se compila y se prueba antes de usarla; si falla, se dibuja el título.',
  ].join('\n');
}

// ---------- Nota de calidad ----------

/** Contraste WCAG entre dos colores. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const h = hex.replace('#', '').slice(0, 6).padEnd(6, '0');
    const [r, g, bl] = [0, 2, 4].map((i) => {
      const c = parseInt(h.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

export interface ScoreCategory { name: string; score: number; notes: string[] }
export interface FilmScore { total: number; pass: boolean; categories: ScoreCategory[]; fixes: string[] }

const clamp10 = (n: number) => Math.max(1, Math.min(10, Math.round(n * 10) / 10));

/** Revisión del archivo exportado: duración, sonido y que no haya cuadros negros. */
export async function checkRender(mp4: string, expectedSeconds?: number): Promise<ScoreCategory> {
  const notes: string[] = [];
  let score = 10;
  if (!existsSync(mp4)) return { name: 'Archivo', score: 1, notes: ['No existe el MP4.'] };
  const r = await ffprobe(['-show_entries', 'stream=codec_type:format=duration', '-of', 'json', mp4]);
  const j = JSON.parse(r.stdout) as { streams: { codec_type: string }[]; format: { duration?: string } };
  const dur = Number(j.format.duration) || 0;
  if (!j.streams.some((s) => s.codec_type === 'audio')) { score -= 3; notes.push('El video no tiene sonido.'); }
  if (expectedSeconds && Math.abs(dur - expectedSeconds) > 0.5) { score -= 2; notes.push(`Dura ${dur.toFixed(1)} s y debía durar ${expectedSeconds.toFixed(1)} s.`); }
  const vol = await ffmpeg(['-i', mp4, '-af', 'volumedetect', '-vn', '-f', 'null', '-']).catch((e) => ({ stderr: String(e) }));
  const mean = Number(/mean_volume:\s*(-?[\d.]+)/.exec(vol.stderr ?? '')?.[1]);
  if (Number.isFinite(mean) && mean < -45) { score -= 3; notes.push('El sonido casi no se oye.'); }
  const black = await ffmpeg(['-i', mp4, '-vf', 'blackdetect=d=0.4:pix_th=0.05', '-an', '-f', 'null', '-']).catch((e) => ({ stderr: String(e) }));
  const blacks = (black.stderr ?? '').match(/black_start/g)?.length ?? 0;
  if (blacks) { score -= 3; notes.push(`Hay ${blacks} tramo(s) en negro.`); }
  if (!notes.length) notes.push(`MP4 correcto: ${dur.toFixed(1)} s con sonido.`);
  return { name: 'Archivo', score: clamp10(score), notes };
}

/** Nota de 1 a 10 por categoría a partir del guion y el reparto de cuadros (y del MP4 si se da). */
export async function evaluateFilm(film: Film, plan: FilmPlan, style: MotionStyle, mp4?: string): Promise<FilmScore> {
  const cats: ScoreCategory[] = [];
  const fixes: string[] = [];
  const secs = plan.scenes.map((p) => p.durationInFrames / plan.fps);

  // Lectura: cada escena dura lo que hay que leer; textos cortos.
  {
    const notes: string[] = [];
    let s = 10;
    film.scenes.forEach((sc, i) => {
      if (secs[i] + 0.05 < readingSeconds(sc) / 1.15) { s -= 2; notes.push(`Escena ${i + 1}: dura ${secs[i].toFixed(1)} s y necesita ${readingSeconds(sc).toFixed(1)} s para leerse.`); }
      if (sceneWords(sc) > 22) { s -= 1.5; notes.push(`Escena ${i + 1}: demasiado texto (${sceneWords(sc)} palabras).`); }
      if ((sc.title ?? '').split(/\s+/).length > 9) { s -= 1; notes.push(`Escena ${i + 1}: título largo; déjalo en 7 palabras.`); }
      const long = [sc.title, sc.text].join(' ').split(/\s+/).find((w) => w.replace(/[*.,]/g, '').length > 15);
      if (long) { s -= 0.5; notes.push(`Escena ${i + 1}: «${long}» es muy larga y puede no caber.`); }
    });
    cats.push({ name: 'Lectura', score: clamp10(s), notes: notes.length ? notes : ['Todo alcanza a leerse.'] });
  }
  // Ritmo.
  {
    const notes: string[] = [];
    let s = 10;
    const total = plan.durationInFrames / plan.fps;
    const avg = total / Math.max(1, secs.length);
    if (avg > 5) { s -= 2; notes.push(`Escenas largas (promedio ${avg.toFixed(1)} s): divide o acorta.`); }
    if (avg < 1.3) { s -= 2; notes.push('Va demasiado rápido para leer.'); }
    secs.forEach((d, i) => { if (d > 8 && !['clip', 'libre'].includes(film.scenes[i].kind) && !film.scenes[i].voice) { s -= 1; notes.push(`Escena ${i + 1} dura ${d.toFixed(1)} s.`); } });
    if (Math.abs(total - film.target) / film.target > 0.3) { s -= Math.abs(total - film.target) / film.target > 0.45 ? 3 : 1.5; notes.push(`Dura ${total.toFixed(0)} s y se pidió ${film.target} s.`); }
    cats.push({ name: 'Ritmo', score: clamp10(s), notes: notes.length ? notes : [`${total.toFixed(1)} s, escenas de ${avg.toFixed(1)} s en promedio.`] });
  }
  // Contraste.
  {
    const notes: string[] = [];
    let s = 10;
    const ct = contrastRatio(style.colors.text, style.colors.bg);
    const cp = contrastRatio(style.colors.primary, style.colors.bg);
    if (ct < 4.5) { s -= ct < 3 ? 5 : 3; notes.push(`El texto se lee mal sobre el fondo (contraste ${ct.toFixed(1)}).`); }
    if (cp < 2.2) { s -= 2; notes.push(`El color principal se pierde en el fondo (contraste ${cp.toFixed(1)}).`); }
    cats.push({ name: 'Contraste', score: clamp10(s), notes: notes.length ? notes : [`Texto ${ct.toFixed(1)}:1, acento ${cp.toFixed(1)}:1.`] });
  }
  // Estructura.
  {
    const notes: string[] = [];
    let s = 10;
    const first = film.scenes[0].kind;
    const last = film.scenes[film.scenes.length - 1].kind;
    if (!['portada', 'cinetica', 'titular', 'tresd', 'cifra', 'producto', 'libre'].includes(first)) { s -= 2; notes.push('La primera escena no engancha: empieza con portada, cinetica o titular.'); }
    if (!['cta', 'logo'].includes(last) && !film.scenes.some((x) => x.kind === 'cta')) { s -= 3; notes.push('Falta la llamada a la acción al final.'); }
    if (film.scenes.filter((x) => x.kind === 'portada').length > 1) { s -= 2; notes.push('Hay más de una portada: va solo al inicio.'); }
    if (film.scenes.filter((x) => x.kind === 'cta').length > 1) { s -= 2; notes.push('Hay más de un cierre: deja una sola llamada a la acción.'); }
    const lastCta = film.scenes.map((x) => x.kind).lastIndexOf('cta');
    if (lastCta >= 0 && film.scenes.slice(lastCta + 1).some((x) => x.kind !== 'logo')) { s -= 2; notes.push('Hay escenas después de la llamada a la acción.'); }
    if (film.scenes.length < 3 && film.target > 8) { s -= 2; notes.push('Muy pocas escenas para la duración.'); }
    cats.push({ name: 'Estructura', score: clamp10(s), notes: notes.length ? notes : ['Gancho al inicio y cierre con llamada a la acción.'] });
  }
  // Variedad.
  {
    const notes: string[] = [];
    let s = 10;
    for (let i = 2; i < film.scenes.length; i++) if (film.scenes[i].kind === film.scenes[i - 1].kind && film.scenes[i].kind === film.scenes[i - 2].kind) { s -= 2; notes.push(`Escenas ${i - 1} a ${i + 1} son del mismo tipo.`); }
    const keys = film.scenes.map((x) => `${x.kind}|${(x.title ?? x.text ?? '').toLowerCase()}`);
    const dup = keys.filter((k, i) => keys.indexOf(k) !== i).length;
    if (dup) { s -= 2 * dup; notes.push(`${dup} escena(s) repetida(s).`); }
    const kinds = new Set(film.scenes.map((x) => x.kind)).size;
    if (film.scenes.length >= 5 && kinds < 3) { s -= 2; notes.push('Usa más tipos de escena.'); }
    cats.push({ name: 'Variedad', score: clamp10(s), notes: notes.length ? notes : [`${kinds} tipos de escena distintos.`] });
  }
  // Datos.
  {
    const ex = film.scenes.map((x, i) => (x.example ? i + 1 : 0)).filter(Boolean);
    const empty = film.scenes.map((x, i) => (['producto', 'dispositivo', 'clip', 'galeria'].includes(x.kind) && !x.image && !x.video && !x.images?.length ? i + 1 : 0)).filter(Boolean);
    const notes: string[] = [];
    let s = 10;
    if (ex.length) { s -= 2; notes.push(`Escena(s) ${ex.join(', ')} con datos de ejemplo (salen marcados): confírmalos antes de publicar.`); }
    if (empty.length) { s -= 3; notes.push(`Escena(s) ${empty.join(', ')} esperan una foto o video (imagen_motion).`); }
    cats.push({ name: 'Datos y material', score: clamp10(s), notes: notes.length ? notes : ['Sin datos inventados y con todo el material.'] });
  }
  // Marca.
  {
    const notes: string[] = [];
    let s = 10;
    if (film.client && !film.brand.logo && !film.brand.name) { s -= 3; notes.push('Es para una marca pero no lleva su nombre ni su logo.'); }
    if (film.client && !film.scenes.some((x) => x.kind === 'logo') && !film.brand.name) { s -= 1; notes.push('Agrega el logo al cierre.'); }
    cats.push({ name: 'Marca', score: clamp10(s), notes: notes.length ? notes : [film.client ? 'Con los colores y el logo de la marca.' : 'Sin marca asignada.'] });
  }
  // Sonido.
  {
    const notes: string[] = [];
    let s = 10;
    if (film.music.off && !film.voice.enabled) { s -= 4; notes.push('No tiene música ni voz.'); }
    if (!film.sfx) { s -= 1; notes.push('Sin efectos de sonido en los cambios.'); }
    if (film.voice.enabled && !film.scenes.some((x) => x.voice)) { s -= 2; notes.push('La voz en off está activa pero ninguna escena tiene texto de voz.'); }
    cats.push({ name: 'Sonido', score: clamp10(s), notes: notes.length ? notes : [`Música ${film.music.file ? 'propia' : 'sintetizada'}${film.voice.enabled ? ' con voz en off' : ''} y efectos.`] });
  }
  if (mp4) cats.push(await checkRender(mp4, plan.durationInFrames / plan.fps));
  for (const c of cats) if (c.score < 8) fixes.push(...c.notes.map((n) => `${c.name}: ${n}`));
  const total = clamp10(cats.reduce((a, c) => a + c.score, 0) / cats.length);
  return { total, pass: total >= PASS_SCORE && cats.every((c) => c.score >= 6), categories: cats, fixes };
}

/** La nota en texto, para el chat o la app. */
export function formatScore(s: FilmScore): string {
  return [
    `Nota: ${s.total}/10 — ${s.pass ? 'se puede entregar' : 'NO se entrega todavía (mínimo 8)'}`,
    ...s.categories.map((c) => `- ${c.name}: ${c.score}/10 · ${c.notes.join(' ')}`),
    ...(s.fixes.length && !s.pass ? ['', 'Para subir la nota:', ...s.fixes.map((f) => `• ${f}`)] : []),
  ].join('\n');
}
