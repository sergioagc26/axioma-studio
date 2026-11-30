import type { MotionStyle } from '@axioma/schema';
import { compileFreeScene } from './freescene.ts';
import { llmJson } from './llm.ts';

/**
 * Escenas libres con la IA local: la IA escribe solo el dibujo animado (TSX) y se compila, se
 * revisa y se prueba antes de usarlo. Si falla, se le devuelve el error y lo intenta otra vez.
 */
const SYSTEM = [
  'Escribes UNA escena animada para Remotion en TSX. Solo el código, sin import ni export.',
  'Define exactamente: function Escena({ frame, fps, dur, width, height, u, colors, fonts, title, text, items }) { ... return (<div>...</div>); }',
  'Tienes disponibles: interpolate(frame, [a, b], [x, y], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }), spring({ frame, fps }), Easing y random(semilla) (determinista). Math está permitido.',
  'colors: { bg, bg2, primary, secondary, text, muted }. fonts: { heading, body }. u = 1 en un lienzo de 1080 px de lado corto: multiplica tamaños por u.',
  'Prohibido: fetch, window, document, this, clases, eval, Function, imágenes o enlaces externos, Date, setTimeout. Solo etiquetas div, span, svg, g, path, circle, rect, line, polyline, polygon, ellipse, text, defs, linearGradient, radialGradient, stop.',
  'La animación depende SOLO de frame (sin estado). Llena la pantalla (position absolute, inset 0) y deja libres el 12 % de arriba y el 17 % de abajo.',
].join('\n');

export async function writeFreeScene(description: string, style: MotionStyle, opts: { tries?: number } = {}): Promise<{ code: string; compiled: string }> {
  let last = '';
  for (let i = 0; i < (opts.tries ?? 3); i++) {
    const user = `Escena: ${description}\nEstilo: ${style.name}, colores ${JSON.stringify(style.colors)}.${last ? `\n\nTu intento anterior falló: ${last}\nCorrígelo.` : ''}`;
    const { code } = await llmJson<{ code: string }>(SYSTEM, user, { type: 'object', required: ['code'], properties: { code: { type: 'string' } } }, { temperature: 0.4, timeoutMs: 240_000 });
    try {
      return { code, compiled: await compileFreeScene(code) };
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(`La IA local no logró una escena libre segura: ${last}`);
}
