import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MOTION_STYLES, MotionStyle, resolveMotionStyle, type Film } from '@axioma/schema';
import { WORKSPACE, slugify } from './paths.ts';

/** Estilos propios guardados con nombre (workspace/motion-estilos.json). */
export const motionStylesFile = () => path.join(WORKSPACE, 'motion-estilos.json');

export async function customMotionStyles(): Promise<Record<string, MotionStyle>> {
  const f = motionStylesFile();
  if (!existsSync(f)) return {};
  try {
    const raw = JSON.parse(await readFile(f, 'utf8')) as Record<string, unknown>;
    const out: Record<string, MotionStyle> = {};
    for (const [k, v] of Object.entries(raw)) {
      const p = MotionStyle.safeParse(v);
      if (p.success) out[k] = p.data;
    }
    return out;
  } catch {
    return {};
  }
}

/** Los 8 estilos y los propios. */
export async function allMotionStyles(): Promise<Record<string, MotionStyle>> {
  return { ...MOTION_STYLES, ...(await customMotionStyles()) };
}

/** Estilo final de una película (con sus cambios). */
export async function filmStyle(film: Pick<Film, 'style' | 'styleOverride'>): Promise<MotionStyle> {
  return resolveMotionStyle(film, await customMotionStyles());
}

/** Guarda el estilo actual de una película con un nombre. Devuelve su id. */
export async function saveMotionStyle(name: string, film: Pick<Film, 'style' | 'styleOverride'>): Promise<MotionStyle> {
  const clean = name.trim().slice(0, 40);
  if (!clean) throw new Error('Ponle un nombre al estilo.');
  const id = `propio-${slugify(clean)}`;
  if (MOTION_STYLES[id]) throw new Error('Ese nombre ya lo usa un estilo de la app.');
  const style: MotionStyle = { ...(await filmStyle(film)), id, name: clean };
  const all = await customMotionStyles();
  all[id] = style;
  await mkdir(path.dirname(motionStylesFile()), { recursive: true });
  await writeFile(motionStylesFile(), JSON.stringify(all, null, 2));
  return style;
}

export async function deleteMotionStyle(id: string): Promise<void> {
  const all = await customMotionStyles();
  if (!all[id]) throw new Error(`No hay un estilo propio «${id}».`);
  delete all[id];
  await writeFile(motionStylesFile(), JSON.stringify(all, null, 2));
}
