import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BrandKit, BrandTemplate, type Film } from '@axioma/schema';
import { clientLogo, kitFile, readKit, saveKit } from './kit.ts';
import { WORKSPACE } from './paths.ts';

/** Plantilla guardada en el kit de la marca, si tiene. */
export function kitTemplate(kit: BrandKit | null): BrandTemplate | null {
  const p = BrandTemplate.safeParse(kit?.template);
  return p.success ? p.data : null;
}

/** Aplica la plantilla de la marca a una película (sin guardar). */
export function applyTemplateTo(film: Film, kit: BrandKit | null): Film {
  const t = kitTemplate(kit);
  if (!t) return film;
  const m = t.motion;
  const out: Film = structuredClone(film);
  out.style = m.style;
  out.styleOverride = {
    ...out.styleOverride,
    ...(m.colors ? { colors: { ...out.styleOverride.colors, ...m.colors } } : {}),
    ...(m.fonts ? { fonts: { ...out.styleOverride.fonts, ...m.fonts } } : {}),
    ...(m.background ? { background: m.background } : {}),
    ...(m.transitions?.length ? { transitions: m.transitions } : {}),
    ...(m.radius != null ? { radius: m.radius } : {}),
    ...(m.mood ? { mood: m.mood } : {}),
  };
  if (m.pace) out.pace = m.pace;
  if (m.leaks != null) out.finish.leaks = m.leaks;
  return out;
}

/** Guarda el diseño de una película como plantilla de la marca (los siguientes salen igual). */
export async function saveBrandTemplate(client: string, film: Film): Promise<BrandTemplate> {
  if (!client?.trim()) throw new Error('Falta la marca (cliente) para guardar la plantilla.');
  const kit = (await readKit(client)) ?? (await saveKit(client, {}));
  const prev = kitTemplate(kit);
  const tpl = BrandTemplate.parse({
    savedAt: new Date().toISOString(),
    from: film.id,
    motion: { style: film.style, format: film.format, colors: film.styleOverride.colors, fonts: film.styleOverride.fonts, background: film.styleOverride.background, transitions: film.styleOverride.transitions, radius: film.styleOverride.radius, mood: film.styleOverride.mood ?? film.music.mood, pace: film.pace, leaks: film.finish.leaks },
    edicion: prev?.edicion ?? {},
  });
  await writeFile(kitFile(client), JSON.stringify({ ...kit, template: tpl }, null, 2));
  return tpl;
}

/** Guarda lo de edición de reels en la plantilla (gráficos Pro, destellos, subtítulos, títulos). */
export async function saveEditTemplate(client: string, edicion: BrandTemplate['edicion']): Promise<void> {
  const kit = (await readKit(client)) ?? (await saveKit(client, {}));
  const prev = kitTemplate(kit);
  const tpl = { savedAt: new Date().toISOString(), motion: prev?.motion ?? { style: 'editorial' }, from: prev?.from, edicion: { ...prev?.edicion, ...edicion } };
  await writeFile(kitFile(client), JSON.stringify({ ...kit, template: BrandTemplate.parse(tpl) }, null, 2));
}

export interface BrandSummary { id: string; name: string; colors: BrandKit['colors']; fonts: BrandKit['fonts']; sector?: string; logo: boolean; template: boolean; templateStyle?: string }

/** Marcas con kit (y si tienen plantilla). */
export async function listBrands(): Promise<BrandSummary[]> {
  const root = path.join(WORKSPACE, 'clientes');
  if (!existsSync(root)) return [];
  const out: BrandSummary[] = [];
  for (const d of await readdir(root)) {
    const f = path.join(root, d, 'kit.json');
    if (!existsSync(f)) continue;
    try {
      const kit = BrandKit.parse(JSON.parse(await readFile(f, 'utf8')));
      const t = kitTemplate(kit);
      out.push({ id: d, name: kit.name, colors: kit.colors, fonts: kit.fonts, sector: kit.sector, logo: Boolean(await clientLogo(d)), template: Boolean(t), templateStyle: t?.motion.style });
    } catch { /* kit dañado */ }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
