import { existsSync } from 'node:fs';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { nativeFormat, sceneLength, type Film, type FilmFormatId, type FilmScene } from '@axioma/schema';
import { createFilm, filmDir, renderFilm } from './film.ts';
import { readProject, writeProject } from './store.ts';

/**
 * Motion graphics dentro de los reels:
 * - B-roll animado: una animación encima de lo que se dice, sin cortar la voz (la imagen cambia,
 *   el audio del reel sigue igual).
 * - Gráficos «Pro»: los gráficos del reel con fondo de aurora y panel de cristal.
 * - Destellos de luz en los cambios de escena.
 */

/** Escena animada a partir de un texto: con número → cifra (dicho en el video, no inventado); si no, cinética. */
export function brollScene(text: string): Partial<FilmScene> {
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 140);
  const num = /(\$?)\s?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)\s?(%|k|mil|millones|x)?/i.exec(clean);
  if (num) {
    const value = Number(num[2].replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
    if (Number.isFinite(value)) {
      const rest = clean.replace(num[0], '').replace(/\s+/g, ' ').trim();
      return { kind: 'cifra', value, prefix: num[1] || undefined, suffix: num[3] ? (num[3] === '%' ? '%' : ` ${num[3]}`) : undefined, title: rest.split(/\s+/).slice(0, 7).join(' ') || undefined };
    }
  }
  const words = clean.split(' ').slice(0, 12);
  // La palabra más larga se destaca.
  const key = words.reduce((a, b) => (b.replace(/\W/g, '').length > a.replace(/\W/g, '').length ? b : a), '');
  return { kind: 'cinetica', text: words.map((w) => (w === key ? `*${w}*` : w)).join(' ') };
}

/**
 * Pone b-roll animado en escenas de un reel. `scenes` son números (1 = la primera); el texto sale
 * del texto en pantalla de la escena, de su frase del guion o del que se pase.
 */
export async function animatedBroll(dir: string, scenes: number[], opts: { text?: string; style?: string; onProgress?: (m: string) => void } = {}): Promise<{ scene: number; file: string }[]> {
  const project = await readProject(dir);
  const format: FilmFormatId = nativeFormat(project.format) as FilmFormatId;
  const done: { scene: number; file: string }[] = [];
  for (const n of scenes) {
    const sc = project.scenes[n - 1];
    if (!sc) throw new Error(`El reel no tiene escena ${n}.`);
    const text = opts.text ?? sc.onScreenText ?? sc.scriptText ?? sc.title;
    if (!text?.trim()) throw new Error(`La escena ${n} no tiene texto para animar: pásalo en «texto».`);
    opts.onProgress?.(`Animando la escena ${n}…`);
    const seconds = Math.max(0.8, sceneLength(sc));
    const film = await createFilm({ title: `broll ${project.id} ${n}`, style: opts.style ?? 'tecnologico', format, target: seconds, music: { off: true, volume: 0, seed: 1 }, sfx: false, finish: { leaks: false, beatCuts: false, motionBlur: false, vignette: true }, scenes: [{ ...brollScene(text), duration: seconds }] } as Partial<Film>, { client: project.client });
    try {
      const r = await renderFilm(film.id, { quality: 'alta' });
      const rel = path.join('media', 'broll', `animado-${sc.id}.mp4`);
      await mkdir(path.join(dir, 'media', 'broll'), { recursive: true });
      await copyFile(r.out, path.join(dir, rel));
      sc.brollFile = rel.split(path.sep).join('/');
      sc.visual = 'broll';
      done.push({ scene: n, file: path.join(dir, rel) });
    } finally {
      // La película auxiliar no se guarda en la lista de motion graphics.
      if (existsSync(filmDir(film.id))) await rm(filmDir(film.id), { recursive: true, force: true });
    }
  }
  await writeProject(dir, project);
  return done;
}

/** Gráficos del reel con el aspecto «Pro» (o de vuelta al oscuro). Devuelve cuántos cambió. */
export async function setProGraphics(dir: string, on = true): Promise<number> {
  const project = await readProject(dir);
  let n = 0;
  for (const sc of project.scenes) {
    if (sc.visual !== 'motion' && sc.visual !== 'texto') continue;
    sc.motionStyle = { ...sc.motionStyle, background: on ? 'pro' : 'oscuro' };
    n++;
  }
  await writeProject(dir, project);
  return n;
}

/** Destellos de luz en los cambios de escena del reel. */
export async function setReelLeaks(dir: string, on = true): Promise<void> {
  const project = await readProject(dir);
  project.finish.leaks = on;
  await writeProject(dir, project);
}
