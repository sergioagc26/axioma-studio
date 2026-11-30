import { FILM_FORMATS, FilmBackground, FilmMood, FilmScene, FilmTransition, MOTION_STYLE_IDS, MOTION_STYLES, type Film, type FilmFormatId } from '@axioma/schema';
import { readFilm, saveFilm } from './film.ts';
import { voiceLine } from './filmidea.ts';
import { llmJson, llmReady } from './llm.ts';
import { customMotionStyles } from './motionstyles.ts';

/**
 * «¿Cambiamos algo?»: cambios rápidos (más rápido, más calmado, otro look, otra música) y pedidos
 * en lenguaje normal. Cada cambio se guarda con historial, así que todo se puede deshacer.
 */
export type QuickChange = 'rapido' | 'calmado' | 'look' | 'musica';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const MOODS = FilmMood.options;
const STYLE_WORDS: Record<string, string> = { neon: 'neon', impacto: 'impacto', editorial: 'editorial', minimal: 'minimal', minimalista: 'minimal', lujo: 'lujo', elegante: 'lujo', fresco: 'fresco', tecnologico: 'tecnologico', tech: 'tecnologico', retro: 'retro' };
const MOOD_WORDS: Record<string, Film['music']['mood']> = { energica: 'energico', energico: 'energico', tech: 'tech', tecnologica: 'tech', electronica: 'tech', inspiradora: 'inspirador', inspirador: 'inspirador', emotiva: 'inspirador', elegante: 'elegante', suave: 'elegante', tranquila: 'elegante' };

/** Aplica un cambio rápido (sin guardar). */
export function quickChange(film: Film, kind: QuickChange, styleIds: string[] = MOTION_STYLE_IDS): { film: Film; label: string } {
  const f: Film = structuredClone(film);
  if (kind === 'rapido') {
    f.pace = Math.min(2, Math.round(f.pace * 1.25 * 100) / 100);
    f.target = Math.max(6, Math.round(f.target * 0.8));
    f.styleOverride.transitions = ['latigazo', 'golpe', 'zoom', 'barrido'];
    return { film: f, label: 'Más rápido' };
  }
  if (kind === 'calmado') {
    f.pace = Math.max(0.5, Math.round(f.pace * 0.8 * 100) / 100);
    f.target = Math.min(180, Math.round(f.target * 1.2));
    f.styleOverride.transitions = ['fundido', 'deslizar', 'iris'];
    return { film: f, label: 'Más calmado' };
  }
  if (kind === 'look') {
    const i = styleIds.indexOf(f.style);
    f.style = styleIds[(i + 1) % styleIds.length];
    // El look nuevo trae sus propios fondos y transiciones; los colores de la marca se quedan.
    f.styleOverride = { colors: f.styleOverride.colors, fonts: undefined };
    return { film: f, label: `Otro look: ${MOTION_STYLES[f.style]?.name ?? f.style}` };
  }
  const cur = f.music.mood ?? MOTION_STYLES[f.style]?.mood ?? 'inspirador';
  f.music = { ...f.music, mood: MOODS[(MOODS.indexOf(cur) + 1) % MOODS.length], seed: f.music.seed + 1, file: undefined, off: false };
  return { film: f, label: `Otra música: ${f.music.mood}` };
}

/** Escena por número («la escena 3») o la última si dice «la última». */
function sceneAt(f: Film, t: string): number | null {
  if (/ultima escena|escena final|el cierre/.test(t)) return f.scenes.length - 1;
  if (/primera escena|la portada|el inicio/.test(t)) return 0;
  const m = /escena\s+(\d{1,2})/.exec(t);
  return m ? Math.min(f.scenes.length - 1, Math.max(0, Number(m[1]) - 1)) : null;
}

/** Entiende pedidos comunes sin IA. Devuelve null si no reconoce nada. */
export function ruleRevision(film: Film, request: string, styleIds: string[] = MOTION_STYLE_IDS): { film: Film; label: string } | null {
  const t = norm(request);
  let f: Film = structuredClone(film);
  const done: string[] = [];
  if (/mas rapid|acelera|mas dinamic|mas ritmo|mas energ/.test(t)) { f = quickChange(f, 'rapido').film; done.push('más rápido'); }
  if (/mas calmad|mas lent|mas tranquil|mas pausad|mas suave/.test(t)) { f = quickChange(f, 'calmado').film; done.push('más calmado'); }
  const sw = Object.keys(STYLE_WORDS).find((w) => new RegExp(`estilo\\s+(?:mas\\s+)?${w}\\b|\\b${w}\\b.*\\bestilo|look\\s+${w}`).test(t));
  if (sw) { f.style = STYLE_WORDS[sw]; f.styleOverride = { colors: f.styleOverride.colors }; done.push(`estilo ${MOTION_STYLES[f.style].name}`); }
  else if (/otro look|otro estilo|otro diseno|cambia(r)? (el )?(look|estilo|diseno)/.test(t)) { const r = quickChange(f, 'look', styleIds); f = r.film; done.push(r.label.toLowerCase()); }
  if (/sin musica|quita(r)? la musica/.test(t)) { f.music.off = true; done.push('sin música'); }
  else {
    const mw = Object.keys(MOOD_WORDS).find((w) => new RegExp(`musica\\s+(?:mas\\s+)?${w}`).test(t));
    if (mw) { f.music = { ...f.music, mood: MOOD_WORDS[mw], off: false, file: undefined }; done.push(`música ${MOOD_WORDS[mw]}`); }
    else if (/otra musica|cambia(r)? (la )?musica|con musica/.test(t)) { const r = quickChange(f, 'musica'); f = r.film; done.push(r.label.toLowerCase()); }
  }
  const fm = /(9:16|4:5|1:1|16:9)/.exec(request)?.[1] ?? (/\bvertical\b/.test(t) ? '9:16' : /horizontal|youtube/.test(t) ? '16:9' : /cuadrad/.test(t) ? '1:1' : /retrato|feed/.test(t) ? '4:5' : null);
  if (fm && fm in FILM_FORMATS && /formato|vertical|horizontal|cuadrad|retrato|feed|youtube|\d+:\d+/.test(t)) { f.format = fm as FilmFormatId; done.push(`formato ${fm}`); }
  const dur = /(?:dur(?:e|a|acion)|de)\s+(\d{1,3})\s*(?:s\b|seg)/.exec(t);
  if (dur) { f.target = Math.max(3, Math.min(180, Number(dur[1]))); done.push(`${f.target} s`); }
  const hex = /#([0-9a-f]{6})\b/i.exec(request)?.[0];
  if (hex && /color/.test(t)) {
    const key = /secundari|segundo/.test(t) ? 'secondary' : /fondo/.test(t) ? 'bg' : /texto|letra/.test(t) ? 'text' : 'primary';
    f.styleOverride.colors = { ...f.styleOverride.colors, [key]: hex.toUpperCase() };
    done.push(`color ${hex}`);
  }
  const bg = FilmBackground.options.find((b) => new RegExp(`fondo\\s+(?:de\\s+)?${b}`).test(t));
  if (bg) { f.styleOverride.background = bg; done.push(`fondo ${bg}`); }
  const tr = FilmTransition.options.find((x) => new RegExp(`transicion(?:es)?\\s+(?:de\\s+|tipo\\s+|con\\s+)?${x}`).test(t));
  if (tr) { f.styleOverride.transitions = [tr]; done.push(`transiciones ${tr}`); }
  if (/sin destellos/.test(t)) { f.finish.leaks = false; done.push('sin destellos'); } else if (/con destellos|pon(er)? destellos/.test(t)) { f.finish.leaks = true; done.push('con destellos'); }
  if (/sin grano/.test(t)) { f.finish.grain = false; done.push('sin grano'); } else if (/con grano|pon(er)? grano/.test(t)) { f.finish.grain = true; done.push('con grano'); }
  if (/sin voz/.test(t)) { f.voice.enabled = false; done.push('sin voz en off'); }
  else if (/con voz|pon(er|le)? voz|voz en off/.test(t)) {
    f.voice.enabled = true;
    for (const s of f.scenes) s.voice ??= voiceLine(s);
    done.push('con voz en off');
  }
  if (/sin efectos/.test(t)) { f.sfx = false; done.push('sin efectos'); }
  if (/60 ?fps|60 cuadros/.test(t)) { f.fps = 60; done.push('60 cuadros'); }
  const at = sceneAt(f, t);
  if (at != null && /quita(r)?|borra(r)?|elimina(r)?/.test(t) && /escena/.test(t)) {
    if (f.scenes.length > 1) { f.scenes.splice(at, 1); done.push(`quité la escena ${at + 1}`); }
  }
  const quoted = /["«“']([^"»”']{1,140})["»”']/.exec(request)?.[1];
  if (quoted && /titulo|texto|frase|boton|cta/.test(t)) {
    const i = at ?? 0;
    const sc = f.scenes[i];
    if (/boton|cta/.test(t)) sc.cta = quoted.slice(0, 40);
    else if (sc.kind === 'cinetica' || sc.kind === 'cita') sc.text = quoted;
    else sc.title = quoted;
    done.push(`texto de la escena ${i + 1}`);
  }
  if (!done.length) return null;
  return { film: f, label: done.join(', ').replace(/^./, (c) => c.toUpperCase()) };
}

const PATCH_SCHEMA = {
  type: 'object', required: ['changes', 'summary'],
  properties: {
    summary: { type: 'string' },
    changes: {
      type: 'array', maxItems: 12,
      items: { type: 'object', required: ['field'], properties: { scene: { type: 'number' }, field: { type: 'string' }, value: {} } },
    },
  },
};
const SCENE_FIELDS = new Set(['title', 'subtitle', 'text', 'items', 'items2', 'value', 'prefix', 'suffix', 'price', 'oldPrice', 'cta', 'background', 'transition', 'duration', 'voice', 'kind']);
const FILM_FIELDS = new Set(['title', 'style', 'format', 'target', 'pace']);

/** Aplica los cambios que propuso la IA, solo en campos permitidos y validando todo. */
export function applyPatch(film: Film, changes: { scene?: number; field: string; value: unknown }[]): Film {
  const f: Film = structuredClone(film);
  for (const c of changes) {
    if (typeof c.scene === 'number' && c.scene >= 1 && c.scene <= f.scenes.length && SCENE_FIELDS.has(c.field)) {
      const cand = { ...f.scenes[c.scene - 1], [c.field]: c.value };
      const p = FilmScene.safeParse(cand);
      if (p.success) f.scenes[c.scene - 1] = p.data;
    } else if (c.scene == null && FILM_FIELDS.has(c.field)) {
      const cand = { ...f, [c.field]: c.value };
      if (c.field === 'style' && !MOTION_STYLES[String(c.value)]) continue;
      if (c.field === 'format' && !(String(c.value) in FILM_FORMATS)) continue;
      Object.assign(f, cand);
    } else if (c.scene == null && ['primary', 'secondary', 'bg', 'text'].includes(c.field) && typeof c.value === 'string' && /^#[0-9a-f]{6}$/i.test(c.value)) {
      f.styleOverride.colors = { ...f.styleOverride.colors, [c.field]: c.value };
    }
  }
  return f;
}

/** «¿Cambiamos algo?»: aplica un pedido en palabras normales y lo guarda (se puede deshacer). */
export async function reviseFilm(id: string, request: string, opts: { ia?: boolean } = {}): Promise<{ film: Film; label: string }> {
  if (!request?.trim()) throw new Error('Escribe qué quieres cambiar.');
  const film = await readFilm(id);
  const ids = [...MOTION_STYLE_IDS, ...Object.keys(await customMotionStyles())];
  const rule = ruleRevision(film, request, ids);
  if (rule) return { film: await saveFilm(rule.film, { label: rule.label }), label: rule.label };
  if (opts.ia === false || !(await llmReady())) throw new Error('No entendí el cambio. Prueba con: «más rápido», «otro look», «otra música», «estilo lujo», «formato 1:1», «cambia el título de la escena 2 a "…"» o «quita la escena 3».');
  const scenes = film.scenes.map((s, i) => `${i + 1}. ${s.kind}: ${JSON.stringify({ title: s.title, subtitle: s.subtitle, text: s.text, items: s.items, cta: s.cta, price: s.price })}`).join('\n');
  const res = await llmJson<{ summary: string; changes: { scene?: number; field: string; value: unknown }[] }>(
    'Editas el guion de un motion graphics. Devuelve solo los cambios pedidos como JSON. Campos de escena: title, subtitle, text, items, items2, value, price, oldPrice, cta, background, transition, duration, voice. Campos de la película (sin "scene"): title, style (neon, impacto, editorial, minimal, lujo, fresco, tecnologico, retro), format, target (segundos), pace, primary, secondary. No inventes cifras ni precios. summary: una frase corta en español diciendo qué cambiaste.',
    `Guion actual:\n${scenes}\n\nPedido: ${request}`,
    PATCH_SCHEMA, { temperature: 0.2 },
  );
  const next = applyPatch(film, res.changes ?? []);
  if (JSON.stringify(next) === JSON.stringify(film)) throw new Error('No encontré nada que cambiar con ese pedido. Dilo de otra forma.');
  const label = (res.summary || 'Cambio con IA').slice(0, 120);
  return { film: await saveFilm(next, { label }), label };
}

/** Cambio rápido guardado. */
export async function quickReviseFilm(id: string, kind: QuickChange): Promise<{ film: Film; label: string }> {
  const film = await readFilm(id);
  const r = quickChange(film, kind, [...MOTION_STYLE_IDS, ...Object.keys(await customMotionStyles())]);
  return { film: await saveFilm(r.film, { label: r.label }), label: r.label };
}
