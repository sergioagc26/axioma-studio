import { Easing, interpolate, spring } from 'remotion';
import type { Film, FilmScene, MotionStyle } from '@axioma/schema';

/** Lo que recibe cada escena de la película. */
export interface SceneProps {
  s: FilmScene;
  /** Cuadro dentro de la escena y lo que dura. */
  f: number;
  dur: number;
  fps: number;
  st: MotionStyle;
  /** Unidad: 1 = 1 px en un lienzo de 1080 de lado corto. */
  u: number;
  W: number;
  H: number;
  wide: boolean;
  media: Record<string, string>;
  logoSrc?: string;
  heading: string;
  body: string;
  film: Film;
}

export const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
export const easeOut = Easing.bezier(0.16, 1, 0.3, 1);
export const easeInOut = Easing.bezier(0.65, 0, 0.35, 1);

/** Resorte que empieza en `start` cuadros. */
export const pop = (f: number, fps: number, start = 0, damping = 14, len = 18) => spring({ frame: f - start, fps, config: { damping, stiffness: 150, mass: 0.7 }, durationInFrames: len });
/** 0→1 entre dos cuadros, con salida suave. */
export const ramp = (f: number, a: number, b: number, ease = easeOut) => interpolate(f, [a, b], [0, 1], { ...clamp, easing: ease });

/** Tamaño de letra que cabe: baja con el largo del texto, entre max y min. */
export function fit(text: string | undefined, max: number, min: number, chars = 14): number {
  const n = (text ?? '').length;
  if (n <= chars) return max;
  return Math.max(min, max * Math.sqrt(chars / n));
}

/** Aleatorio determinista (mismo resultado en cada cuadro). */
export function rand(seed: number) {
  let x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/** Color con transparencia (hex de 6 dígitos + alfa 0–1). */
export function alpha(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  return `#${full}${Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0')}`;
}

/** Fondo claro (para elegir sombras y contrastes). */
export function isLight(hex: string): boolean {
  const h = hex.replace('#', '').slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6;
}

/** Partes de un texto con *destacado*. */
export function marked(text: string): { w: string; hi: boolean }[] {
  const out: { w: string; hi: boolean }[] = [];
  let hi = false;
  for (const raw of text.split(/\s+/).filter(Boolean)) {
    const starts = raw.startsWith('*');
    const ends = raw.endsWith('*') && raw.length > 1;
    if (starts) hi = true;
    out.push({ w: raw.replace(/\*/g, ''), hi });
    if (ends || (starts && raw.length > 1 && raw.slice(1).includes('*'))) hi = false;
  }
  return out;
}

export const upper = (st: MotionStyle, t?: string) => (t ? (st.upper ? t.toUpperCase() : t) : '');
