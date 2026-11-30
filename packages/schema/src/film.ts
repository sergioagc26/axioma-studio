import { z } from 'zod';
import { FONT_FAMILIES } from './presets.ts';

/**
 * Motion graphics: videos 100 % animados a partir de una idea, sin material grabado.
 * Un video es una «película»: un guion JSON de 1 a 30 escenas que Remotion dibuja. El motor
 * sintetiza el sonido con los mismos cuadros (ver planFilm), así que imagen y audio coinciden.
 */

// ---------- Catálogos ----------

/** 21 tipos de escena, por grupo. */
export const SCENE_GROUPS: Record<string, string[]> = {
  Texto: ['portada', 'cinetica', 'titular', 'cita'],
  Listas: ['puntos', 'cuadricula', 'pasos', 'comparacion'],
  Datos: ['cifra', 'dona', 'barras', 'linea'],
  Venta: ['producto', 'precio', 'cta', 'logo'],
  '3D y material propio': ['tresd', 'dispositivo', 'clip', 'galeria'],
  Libre: ['libre'],
};
export const FilmSceneKind = z.enum(['portada', 'cinetica', 'titular', 'cita', 'puntos', 'cuadricula', 'pasos', 'comparacion', 'cifra', 'dona', 'barras', 'linea', 'producto', 'precio', 'cta', 'logo', 'tresd', 'dispositivo', 'clip', 'galeria', 'libre']);
export type FilmSceneKind = z.infer<typeof FilmSceneKind>;

/** Qué es cada escena y qué campos usa (lo lee la IA y la guía). */
export const SCENE_INFO: Record<FilmSceneKind, string> = {
  portada: 'Título grande de apertura. title, subtitle.',
  cinetica: 'Texto que entra palabra por palabra al ritmo. text (máx. 14 palabras; *palabra* se destaca).',
  titular: 'Una frase fuerte con subrayado animado. title, subtitle.',
  cita: 'Cita o testimonio real entre comillas. text, subtitle (quién lo dijo).',
  puntos: 'Lista de 2 a 5 puntos que entran uno a uno. title, items.',
  cuadricula: 'Cuadrícula de 2 a 6 tarjetas. title, items.',
  pasos: 'Línea de 2 a 5 pasos numerados que se llena. title, items.',
  comparacion: 'Antes / ahora en dos columnas. title, items (antes), items2 (ahora).',
  cifra: 'Número que sube. value, prefix, suffix, title (qué mide). Solo datos reales.',
  dona: 'Porcentaje en un anillo. value (0–100), title. Solo datos reales.',
  barras: 'Barras que crecen. title, data [{label, value}]. Solo datos reales.',
  linea: 'Línea que se dibuja. title, data [{label, value}]. Solo datos reales.',
  producto: 'Foto del producto flotando en 3D con su precio. image, title, price.',
  precio: 'Precio protagonista (con precio anterior tachado si hay). title, price, oldPrice.',
  cta: 'Llamada a la acción con botón. title, cta (texto del botón), subtitle (enlace o dato de contacto).',
  logo: 'Cierre con el logo de la marca. title (opcional), subtitle.',
  tresd: 'Texto o forma en 3D que gira. title, subtitle.',
  dispositivo: 'Celular o portátil con una captura o un video. device, image o video, title.',
  clip: 'Un video propio a pantalla completa con un rótulo. video, title.',
  galeria: 'Carrusel 3D de fotos. images, title.',
  libre: 'Animación escrita desde cero en TSX (code), compilada y revisada antes de usarla.',
};

export const FilmFormatId = z.enum(['9:16', '4:5', '1:1', '16:9']);
export type FilmFormatId = z.infer<typeof FilmFormatId>;
export const FILM_FORMATS: Record<FilmFormatId, { width: number; height: number; name: string }> = {
  '9:16': { width: 1080, height: 1920, name: 'Vertical (Reels, TikTok, Shorts)' },
  '4:5': { width: 1080, height: 1350, name: 'Retrato (feed de Instagram)' },
  '1:1': { width: 1080, height: 1080, name: 'Cuadrado' },
  '16:9': { width: 1920, height: 1080, name: 'Horizontal (YouTube)' },
};

export const FilmTransition = z.enum(['fundido', 'deslizar', 'barrido', 'giro', 'reloj', 'iris', 'zoom', 'latigazo', 'golpe', 'persiana', 'corte']);
export type FilmTransition = z.infer<typeof FilmTransition>;
export const FilmBackground = z.enum(['aurora', 'malla', 'rejilla', 'particulas', 'rayos', 'ondas', 'formas', 'liso', 'degradado']);
export type FilmBackground = z.infer<typeof FilmBackground>;
export const FilmMood = z.enum(['energico', 'tech', 'inspirador', 'elegante']);
export type FilmMood = z.infer<typeof FilmMood>;
/** Tempo de cada ambiente musical. */
export const MOOD_BPM: Record<FilmMood, number> = { energico: 124, tech: 112, inspirador: 96, elegante: 76 };
export const FilmSfx = z.enum(['pop', 'impacto', 'barrido', 'campana', 'subida']);
export type FilmSfx = z.infer<typeof FilmSfx>;

export const MotionStyle = z.object({
  id: z.string(),
  name: z.string(),
  colors: z.object({ bg: z.string(), bg2: z.string(), primary: z.string(), secondary: z.string(), text: z.string(), muted: z.string() }),
  fonts: z.object({ heading: z.string(), body: z.string() }),
  backgrounds: z.array(FilmBackground).min(1),
  transitions: z.array(FilmTransition).min(1),
  /** Radio de las esquinas de tarjetas y botones, en px a 1080 de ancho. */
  radius: z.number().min(0).max(80),
  mood: FilmMood,
  /** Títulos en mayúsculas. */
  upper: z.boolean().default(false),
  grain: z.boolean().default(false),
});
export type MotionStyle = z.infer<typeof MotionStyle>;

const st = (s: Omit<MotionStyle, 'upper' | 'grain'> & Partial<Pick<MotionStyle, 'upper' | 'grain'>>): MotionStyle => MotionStyle.parse(s);
/** Los 8 estilos visuales. */
export const MOTION_STYLES: Record<string, MotionStyle> = {
  neon: st({ id: 'neon', name: 'Neón', colors: { bg: '#07060F', bg2: '#1A0B2E', primary: '#FF2D95', secondary: '#25F4EE', text: '#FFFFFF', muted: '#B8B3D9' }, fonts: { heading: 'Unbounded', body: 'Space Grotesk' }, backgrounds: ['rejilla', 'rayos', 'particulas'], transitions: ['latigazo', 'golpe', 'zoom', 'barrido'], radius: 22, mood: 'energico' }),
  impacto: st({ id: 'impacto', name: 'Impacto', colors: { bg: '#0B0B0B', bg2: '#1F1F1F', primary: '#FFE600', secondary: '#FF3B1F', text: '#FFFFFF', muted: '#BDBDBD' }, fonts: { heading: 'Anton', body: 'Inter' }, backgrounds: ['rayos', 'formas', 'liso'], transitions: ['golpe', 'latigazo', 'persiana', 'corte'], radius: 6, mood: 'energico', upper: true }),
  editorial: st({ id: 'editorial', name: 'Editorial', colors: { bg: '#F3EEE6', bg2: '#E6DCCB', primary: '#B4442E', secondary: '#1F3A5F', text: '#1A1714', muted: '#6E655B' }, fonts: { heading: 'DM Serif Display', body: 'DM Sans' }, backgrounds: ['malla', 'liso', 'formas'], transitions: ['deslizar', 'persiana', 'fundido', 'barrido'], radius: 4, mood: 'inspirador', grain: true }),
  minimal: st({ id: 'minimal', name: 'Minimal', colors: { bg: '#FFFFFF', bg2: '#F1F1F3', primary: '#111113', secondary: '#3B82F6', text: '#111113', muted: '#71717A' }, fonts: { heading: 'Manrope', body: 'Inter' }, backgrounds: ['liso', 'rejilla', 'ondas'], transitions: ['fundido', 'deslizar', 'zoom'], radius: 18, mood: 'tech' }),
  lujo: st({ id: 'lujo', name: 'Lujo', colors: { bg: '#0C0B09', bg2: '#1C1812', primary: '#D4AF37', secondary: '#F2E6C9', text: '#F7F1E3', muted: '#A79E8A' }, fonts: { heading: 'Cormorant Garamond', body: 'Marcellus' }, backgrounds: ['aurora', 'ondas', 'degradado'], transitions: ['fundido', 'iris', 'reloj'], radius: 2, mood: 'elegante', upper: true, grain: true }),
  fresco: st({ id: 'fresco', name: 'Fresco', colors: { bg: '#FFF6E9', bg2: '#FFE1C2', primary: '#FF6B35', secondary: '#2EC4B6', text: '#1D1B20', muted: '#6B5E57' }, fonts: { heading: 'Fredoka', body: 'Nunito' }, backgrounds: ['formas', 'malla', 'particulas'], transitions: ['zoom', 'giro', 'deslizar', 'iris'], radius: 36, mood: 'inspirador' }),
  tecnologico: st({ id: 'tecnologico', name: 'Tecnológico', colors: { bg: '#050B14', bg2: '#0B1F33', primary: '#38BDF8', secondary: '#A78BFA', text: '#E6F1FF', muted: '#7C93B3' }, fonts: { heading: 'Sora', body: 'JetBrains Mono' }, backgrounds: ['rejilla', 'particulas', 'aurora'], transitions: ['barrido', 'zoom', 'persiana', 'latigazo'], radius: 14, mood: 'tech' }),
  retro: st({ id: 'retro', name: 'Retro', colors: { bg: '#2B1B3D', bg2: '#4A2545', primary: '#FFB627', secondary: '#FF5E5B', text: '#FFF4D6', muted: '#D6B9A8' }, fonts: { heading: 'Righteous', body: 'Work Sans' }, backgrounds: ['rayos', 'ondas', 'degradado'], transitions: ['reloj', 'giro', 'persiana', 'iris'], radius: 28, mood: 'energico', grain: true }),
};
export const MOTION_STYLE_IDS = Object.keys(MOTION_STYLES);

/** La letra está entre las que trae la app (se cargan sin internet). */
export const FILM_FONTS_OK = (f?: string) => Boolean(f && (FONT_FAMILIES as readonly string[]).includes(f));

// ---------- La película ----------

export const FilmScene = z.object({
  id: z.string(),
  kind: FilmSceneKind,
  title: z.string().max(140).optional(),
  subtitle: z.string().max(200).optional(),
  text: z.string().max(400).optional(),
  items: z.array(z.string().max(90)).max(8).optional(),
  items2: z.array(z.string().max(90)).max(8).optional(),
  value: z.number().optional(),
  prefix: z.string().max(8).optional(),
  suffix: z.string().max(12).optional(),
  data: z.array(z.object({ label: z.string().max(24), value: z.number() })).max(10).optional(),
  price: z.string().max(24).optional(),
  oldPrice: z.string().max(24).optional(),
  cta: z.string().max(40).optional(),
  /** Archivos de media/ de la película (rutas relativas a su carpeta). */
  image: z.string().optional(),
  images: z.array(z.string()).max(8).optional(),
  video: z.string().optional(),
  device: z.enum(['celular', 'portatil']).optional(),
  /** Fondo y transición de entrada de esta escena (si no, los del estilo). */
  background: FilmBackground.optional(),
  transition: FilmTransition.optional(),
  /** Segundos fijos; sin esto se calcula según lo que hay que leer (y la voz). */
  duration: z.number().min(0.6).max(20).optional(),
  /** Lo que dice la voz en off durante esta escena. */
  voice: z.string().max(400).optional(),
  /** Escena libre: TSX escrito por la IA y su versión compilada y revisada. */
  code: z.string().max(12000).optional(),
  compiled: z.string().optional(),
  /** Datos inventados para mostrar cómo se vería: salen con la marca «Ejemplo». */
  example: z.boolean().optional(),
});
export type FilmScene = z.infer<typeof FilmScene>;

export const Film = z.object({
  id: z.string(),
  title: z.string().default('Motion graphics'),
  idea: z.string().default(''),
  /** Brief corto que salió de la idea. */
  brief: z.object({ tema: z.string().optional(), objetivo: z.string().optional(), publico: z.string().optional(), tono: z.string().optional() }).default({}),
  client: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  format: FilmFormatId.default('9:16'),
  fps: z.union([z.literal(30), z.literal(60)]).default(30),
  /** Estilo (uno de los 8 o uno propio guardado) y cambios encima. */
  style: z.string().default('editorial'),
  styleOverride: z.object({
    colors: MotionStyle.shape.colors.partial().optional(),
    fonts: MotionStyle.shape.fonts.partial().optional(),
    background: FilmBackground.optional(),
    transitions: z.array(FilmTransition).optional(),
    radius: z.number().optional(),
    mood: FilmMood.optional(),
  }).default({}),
  /** Duración buscada en segundos (las escenas se reparten ese tiempo sin bajar del de lectura). */
  target: z.number().min(3).max(180).default(25),
  /** Velocidad general: menos de 1 = más calmado, más de 1 = más rápido. */
  pace: z.number().min(0.5).max(2).default(1),
  scenes: z.array(FilmScene).min(1).max(30),
  music: z.object({ mood: FilmMood.optional(), file: z.string().optional(), volume: z.number().min(0).max(1).default(0.55), seed: z.number().int().default(1), off: z.boolean().optional() }).default({ volume: 0.55, seed: 1 }),
  sfx: z.boolean().default(true),
  voice: z.object({ enabled: z.boolean().default(false), provider: z.string().optional(), voice: z.string().optional() }).default({ enabled: false }),
  finish: z.object({
    grain: z.boolean().optional(),
    leaks: z.boolean().default(true),
    beatCuts: z.boolean().default(true),
    motionBlur: z.boolean().default(false),
    vignette: z.boolean().default(true),
  }).default({ leaks: true, beatCuts: true, motionBlur: false, vignette: true }),
  /** Logo y nombre de la marca (media/logo.*). */
  brand: z.object({ name: z.string().optional(), logo: z.string().optional() }).default({}),
  /** Cómo se hizo el guion. */
  writer: z.enum(['local', 'claude', 'plantilla', 'manual']).default('manual'),
  /** Última nota del control de calidad. */
  score: z.object({ total: z.number(), at: z.string(), file: z.string().optional() }).optional(),
});
export type Film = z.infer<typeof Film>;

/** El estilo con los cambios de la película y los colores de la marca. */
export function resolveMotionStyle(film: Pick<Film, 'style' | 'styleOverride'>, custom: Record<string, MotionStyle> = {}): MotionStyle {
  const base = custom[film.style] ?? MOTION_STYLES[film.style] ?? MOTION_STYLES.editorial;
  const o = film.styleOverride ?? {};
  return {
    ...base,
    colors: { ...base.colors, ...o.colors },
    fonts: { ...base.fonts, ...o.fonts },
    backgrounds: o.background ? [o.background, ...base.backgrounds.filter((b) => b !== o.background)] : base.backgrounds,
    transitions: o.transitions?.length ? o.transitions : base.transitions,
    radius: o.radius ?? base.radius,
    mood: o.mood ?? base.mood,
  };
}

// ---------- Reparto de cuadros ----------

/** Palabras que hay que leer en la escena. */
export function sceneWords(s: FilmScene): number {
  const all = [s.title, s.subtitle, s.text, s.cta, s.price, s.oldPrice, ...(s.items ?? []), ...(s.items2 ?? []), ...(s.data ?? []).map((d) => d.label)].filter(Boolean).join(' ');
  return all.split(/\s+/).filter(Boolean).length;
}

/** Segundos mínimos para leer la escena (sin la voz). */
export function readingSeconds(s: FilmScene): number {
  const base: Partial<Record<FilmSceneKind, number>> = { portada: 1.6, logo: 1.8, cta: 2.2, cifra: 2, dona: 2.2, barras: 2.6, linea: 2.6, producto: 2.4, galeria: 3, tresd: 2, dispositivo: 2.6, clip: 3, libre: 3 };
  const words = sceneWords(s);
  // ~3,2 palabras por segundo en pantalla, más lo que tarda en armarse cada elemento de una lista.
  const t = (base[s.kind] ?? 1.4) + words / 3.2 + ((s.items?.length ?? 0) + (s.items2?.length ?? 0) + (s.data?.length ?? 0)) * 0.25;
  return Math.min(9, Math.max(1.4, t));
}

/** Cuadros que dura la transición de entrada. */
export const transitionFrames = (t: FilmTransition, fps: number) => (t === 'corte' ? 0 : t === 'golpe' || t === 'latigazo' ? Math.round(fps * 0.3) : Math.round(fps * 0.5));

export interface FilmPlanScene { id: string; from: number; durationInFrames: number; transition: FilmTransition; inFrames: number; background: FilmBackground }
export interface FilmCue { frame: number; sfx: FilmSfx }
export interface FilmPlan { fps: number; width: number; height: number; durationInFrames: number; scenes: FilmPlanScene[]; cues: FilmCue[]; bpm: number }

/**
 * Reparte los cuadros: cada escena dura lo que hay que leer (y nunca menos que su voz en off +
 * 0,4 s), se estira hasta la duración buscada y, con cortes al compás, empieza en un tiempo de la
 * música. Devuelve también los efectos de sonido en sus cuadros.
 * `voiceSeconds[id]` = duración de la voz de esa escena.
 */
export function planFilm(film: Film, style: MotionStyle, voiceSeconds: Record<string, number> = {}): FilmPlan {
  const fps = film.fps;
  const { width, height } = FILM_FORMATS[film.format];
  const bpm = MOOD_BPM[film.music.mood ?? style.mood];
  const beat = (60 / bpm) * fps;
  const mins = film.scenes.map((s) => Math.max(readingSeconds(s) / film.pace, (voiceSeconds[s.id] ?? 0) + 0.4));
  const fixed = film.scenes.map((s) => s.duration);
  const sumMin = mins.reduce((a, b, i) => a + (fixed[i] ?? b), 0);
  const free = mins.reduce((a, b, i) => a + (fixed[i] == null ? b : 0), 0);
  const fixedSum = sumMin - free;
  // Se estira (hasta 1,5×) para llegar a la duración buscada; nunca se acorta bajo el mínimo.
  const stretch = free > 0 ? Math.min(1.5, Math.max(1, (film.target - fixedSum) / free)) : 1;
  let at = 0;
  const scenes: FilmPlanScene[] = film.scenes.map((s, i) => {
    const sec = fixed[i] ?? mins[i] * stretch;
    let frames = Math.max(Math.round(fps * 0.6), Math.round(sec * fps));
    if (film.finish.beatCuts && fixed[i] == null) {
      // El final cae en el tiempo de la música más cercano (sin bajar del mínimo de lectura/voz).
      const end = at + frames;
      let snapped = Math.round(end / beat) * beat;
      if (snapped - at < mins[i] * fps) snapped += beat;
      frames = Math.max(Math.round(fps * 0.6), Math.round(snapped - at));
    }
    const transition = i === 0 ? 'fundido' : s.transition ?? style.transitions[i % style.transitions.length];
    const background = s.background ?? style.backgrounds[(i === 0 ? 0 : Math.floor(i / 2)) % style.backgrounds.length];
    const p: FilmPlanScene = { id: s.id, from: at, durationInFrames: frames, transition, inFrames: i === 0 ? 0 : Math.min(transitionFrames(transition, fps), Math.floor(frames / 2)), background };
    at += frames;
    return p;
  });
  const cues: FilmCue[] = [];
  if (film.sfx) {
    scenes.forEach((p, i) => {
      const s = film.scenes[i];
      if (i > 0) cues.push({ frame: p.from, sfx: p.transition === 'golpe' ? 'impacto' : p.transition === 'corte' ? 'pop' : 'barrido' });
      if (s.kind === 'cifra' || s.kind === 'precio' || s.kind === 'dona') cues.push({ frame: p.from + Math.round(fps * 0.9), sfx: 'pop' });
      if (s.kind === 'cta' || s.kind === 'logo') cues.push({ frame: p.from + Math.round(fps * 0.4), sfx: 'campana' });
    });
    const last = scenes[scenes.length - 1];
    if (scenes.length > 2 && last.from > fps) cues.push({ frame: Math.max(0, last.from - Math.round(fps * 0.8)), sfx: 'subida' });
  }
  return { fps, width, height, durationInFrames: Math.max(1, at), scenes, cues: cues.sort((a, b) => a.frame - b.frame), bpm };
}

/** Props de la composición «Film» de Remotion. */
export type FilmProps = {
  film: Film;
  style: MotionStyle;
  plan: FilmPlan;
  /** URL de cada archivo de media/ (rel → url). */
  media: Record<string, string>;
  /** Banda sonora ya mezclada (música, efectos y voz). */
  audioSrc?: string;
  /** Logo de la marca. */
  logoSrc?: string;
  /** Escala del render (2 = 4K a partir de 1080). */
  scale?: number;
};

/** Id corto para escenas nuevas. */
export const sceneId = (i: number) => `e${(Date.now() % 1e7).toString(36)}${i}`;

/** Valida y completa una película a partir de algo parecido (de la IA o de un archivo). */
export function parseFilm(raw: unknown): Film {
  const now = new Date().toISOString();
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const scenes = Array.isArray(r.scenes) ? r.scenes.slice(0, 30).map((s, i) => ({ id: sceneId(i), ...(s as object) })) : [];
  return Film.parse({ id: 'pelicula', createdAt: now, updatedAt: now, ...r, scenes });
}
