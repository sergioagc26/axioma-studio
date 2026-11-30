import { spawn } from 'node:child_process';
import { FILM_FORMATS, FilmScene, MOTION_STYLES, SCENE_INFO, type Film, type FilmFormatId, type FilmSceneKind } from '@axioma/schema';
import { claudeBin } from './assistant.ts';
import { trackChild } from './cancel.ts';
import { DIRECTOR_SHORT } from './director.ts';
import { llmJson, llmReady } from './llm.ts';
import { REPO_ROOT } from './paths.ts';

/**
 * De una idea a un guion de película: con la IA local, con Claude o con una plantilla (sin IA).
 * Las cifras, precios y porcentajes que no estén en la idea salen marcados como «Ejemplo».
 */
export type FilmWriter = 'auto' | 'local' | 'claude' | 'plantilla';

export interface IdeaOptions {
  style?: string;
  format?: FilmFormatId;
  /** Segundos buscados (25 por defecto). */
  duration?: number;
  client?: string;
  brandName?: string;
  ia?: FilmWriter;
  voice?: boolean;
  onProgress?: (m: string) => void;
}

/** Brief corto a partir de la idea. */
export function shortBrief(idea: string): Film['brief'] {
  const t = idea.toLowerCase();
  const objetivo = /promo|anuncio|venta|vend|oferta|descuento|lanzamiento|pedido|domicilio|compra/.test(t) ? 'Vender: que pidan o compren'
    : /c[oó]mo|pasos|tips|consejos|qu[eé] es|explica|aprende|gu[ií]a/.test(t) ? 'Explicar algo de forma clara'
    : /evento|invita|inscr/.test(t) ? 'Que asistan o se inscriban'
    : 'Dar a conocer';
  const tono = /lujo|premium|elegante/.test(t) ? 'Elegante' : /divertid|juvenil|fiesta/.test(t) ? 'Divertido' : /tecnolog|app|software|ia\b/.test(t) ? 'Moderno y claro' : 'Cercano y directo';
  return { tema: subjectOf(idea), objetivo, tono };
}

/** «Promo de una cafetería con domicilios» → «Cafetería con domicilios». */
export function subjectOf(idea: string): string {
  let s = idea.trim().replace(/[.!?¡¿]+$/g, '');
  s = s.replace(/^(hazme |haz |crea |quiero )?(un |una )?(video |reel |motion graphics? |promo(ci[oó]n)? |anuncio |comercial |explicativo |lanzamiento |presentaci[oó]n |tutorial )*(animado |corto )?(de |del |sobre |para |acerca de )?/i, '');
  s = s.replace(/^(un|una|el|la|los|las|mi|nuestra|nuestro)\s+/i, '');
  return s ? s[0].toUpperCase() + s.slice(1) : 'Tu marca';
}

/** La palabra que despierta el antojo según el negocio. */
const CRAVINGS: [RegExp, string][] = [
  [/cafeter|caf[eé]/, 'café'], [/panader|pan\b/, 'pan'], [/pizz/, 'pizza'], [/hamburgues/, 'hamburguesa'], [/helad/, 'helado'],
  [/pasteler|torta|postre/, 'postre'], [/restaur|comida|cocina/, 'comida rica'], [/sushi/, 'sushi'], [/gimnas|gym|entren/, 'entrenar'],
  [/flor/, 'flores'], [/ropa|moda|tienda/, 'estrenar'], [/barber|peluquer/, 'un buen corte'],
];

/** Plantilla sin IA: estructura probada, textos que salen de la idea (sin inventar datos). */
export function templateFilm(idea: string, o: IdeaOptions = {}): Partial<Film> {
  const subject = subjectOf(idea);
  const t = idea.toLowerCase();
  const craving = CRAVINGS.find(([re]) => re.test(t))?.[1];
  const delivery = /domicili|delivery|env[ií]o|a casa|entrega/.test(t);
  const sale = /promo|anuncio|venta|oferta|descuento|tienda|restaur|cafeter|pizz|panader|comida|domicili/.test(t);
  const howTo = /c[oó]mo|pasos|tips|consejos|gu[ií]a/.test(t);
  const price = idea.match(/\$\s?[\d.,]+|\d[\d.,]*\s?(?:pesos|cop|usd|€|eur)/i)?.[0];
  const pct = idea.match(/(\d{1,3})\s?%/);
  const scenes: Partial<FilmScene>[] = [];
  scenes.push({ kind: 'portada', title: subject, subtitle: delivery ? 'Ahora, hasta tu puerta' : undefined });
  if (craving) scenes.push({ kind: 'cinetica', text: `¿Se te antojó *${craving}*?` });
  else scenes.push({ kind: 'cinetica', text: howTo ? `Te lo explico en *pocos pasos*` : `Esto es para *ti*` });
  if (craving) scenes.push({ kind: 'tresd', title: craving.split(' ')[0].replace(/^./, (c) => c.toUpperCase()) });
  if (delivery) scenes.push({ kind: 'pasos', title: 'Así de fácil', items: ['Elige lo que quieres', 'Haz tu pedido', 'Te lo llevamos'] });
  else if (howTo) scenes.push({ kind: 'pasos', title: 'Paso a paso', items: ['Primero', 'Después', 'Al final'], example: true });
  else scenes.push({ kind: 'puntos', title: 'Lo que encuentras', items: subject.split(/\s+(?:con|y)\s+|,\s*/i).slice(0, 4).map((x) => x[0].toUpperCase() + x.slice(1)) });
  if (pct) scenes.push({ kind: 'dona', value: Number(pct[1]), title: idea.slice(idea.indexOf(pct[0]) + pct[0].length).trim().split(/[.,;]/)[0] || 'de descuento' });
  if (price) scenes.push({ kind: 'precio', title: 'Desde', price: price.replace(/\s+/g, '') });
  if (sale) scenes.push({ kind: 'titular', title: delivery ? `Sin salir de *casa*` : `Hecho con *cuidado*`, subtitle: delivery ? 'Tú pides, nosotros llevamos' : undefined });
  scenes.push({ kind: 'cta', title: delivery ? 'Pide hoy' : sale ? 'Visítanos hoy' : 'Empieza hoy', cta: delivery ? 'Haz tu pedido' : sale ? 'Escríbenos' : 'Más información' });
  if (o.brandName) scenes.push({ kind: 'logo', title: o.brandName });
  if (o.voice) for (const s of scenes) s.voice = voiceLine(s);
  return { title: subject, idea, brief: shortBrief(idea), scenes: scenes as FilmScene[], writer: 'plantilla' };
}

/** Frase de voz en off para una escena (cuando no la escribió la IA). */
export function voiceLine(s: Partial<FilmScene>): string | undefined {
  const parts = [s.title, s.text, s.items?.join(', '), s.cta].filter(Boolean).map((x) => String(x).replace(/\*/g, ''));
  return parts.length ? parts.join('. ').slice(0, 300) : undefined;
}

const KINDS_AI = Object.keys(SCENE_INFO).filter((k) => k !== 'libre' && k !== 'clip' && k !== 'galeria' && k !== 'dispositivo' && k !== 'producto') as FilmSceneKind[];
const SCHEMA = {
  type: 'object',
  required: ['title', 'scenes'],
  properties: {
    title: { type: 'string' },
    scenes: {
      type: 'array', minItems: 3, maxItems: 12,
      items: {
        type: 'object', required: ['kind'],
        properties: {
          kind: { type: 'string', enum: KINDS_AI }, title: { type: 'string' }, subtitle: { type: 'string' }, text: { type: 'string' },
          items: { type: 'array', items: { type: 'string' } }, items2: { type: 'array', items: { type: 'string' } },
          value: { type: 'number' }, prefix: { type: 'string' }, suffix: { type: 'string' },
          data: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'number' } }, required: ['label', 'value'] } },
          price: { type: 'string' }, oldPrice: { type: 'string' }, cta: { type: 'string' }, voice: { type: 'string' },
        },
      },
    },
  },
};

function writerPrompt(idea: string, o: IdeaOptions): { system: string; user: string } {
  const n = Math.max(4, Math.min(10, Math.round((o.duration ?? 25) / 3.3)));
  const system = [
    'Eres director de motion graphics para redes sociales. Escribes el guion de un video 100 % animado, en español, como JSON.',
    DIRECTOR_SHORT,
    'Estructura: una portada al inicio, el cuerpo y UNA llamada a la acción (cta) al final. No repitas escenas.',
    'Tipos de escena que puedes usar:',
    ...KINDS_AI.map((k) => `- ${k}: ${SCENE_INFO[k]}`),
    'Reglas: NUNCA inventes cifras, precios, porcentajes, testimonios, datos de contacto, productos, variedades, ingredientes ni beneficios concretos que no estén en la idea (usa frases generales): si la idea no los trae, no uses cifra, dona, barras, linea, precio ni cita. Textos cortos (títulos de máx. 7 palabras, items de máx. 5). Con *asteriscos* marcas UNA palabra a destacar.',
    o.voice ? 'Cada escena lleva "voice": lo que dice la voz en off en esa escena (una frase corta y natural).' : 'No escribas "voice".',
  ].join('\n');
  const user = `Idea: ${idea}\nDuración: unos ${o.duration ?? 25} segundos, ${n} escenas.${o.brandName ? `\nMarca: ${o.brandName} (cierra con su logo).` : ''}\nDevuelve solo el JSON.`;
  return { system, user };
}

/** Le pide el guion a Claude (Claude Code con la suscripción, sin herramientas). */
async function claudeJson(system: string, user: string): Promise<unknown> {
  const bin = claudeBin();
  if (!bin) throw new Error('Claude no está instalado (npm install).');
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_|ANTHROPIC_API_KEY$)/.test(k)) delete env[k];
  const args = [bin, '-p', `${user}\n\nResponde SOLO con el JSON, sin texto antes ni después.`, '--append-system-prompt', system, '--output-format', 'json', '--max-turns', '1', '--allowedTools', ''];
  const out = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: REPO_ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    trackChild(child);
    let so = '';
    let se = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), 240_000);
    child.stdout.on('data', (d) => (so += d));
    child.stderr.on('data', (d) => (se += d));
    child.on('error', reject);
    child.on('close', (code) => { clearTimeout(timer); code === 0 ? resolve(so) : reject(new Error(`Claude no respondió (${code}). ${se.slice(0, 200)}`)); });
  });
  const res = JSON.parse(out) as { result?: string; is_error?: boolean };
  if (res.is_error || !res.result) throw new Error('Claude no pudo escribir el guion.');
  const m = res.result.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Claude no devolvió un JSON.');
  return JSON.parse(m[0]);
}

/** Números que aparecen en la idea (para saber qué datos son reales). */
const ideaNumbers = (idea: string) => new Set((idea.match(/\d[\d.,]*/g) ?? []).map((x) => Number(x.replace(/\./g, '').replace(',', '.'))));

/** Limpia lo que devolvió una IA: escenas válidas, y datos que no estaban en la idea marcados como ejemplo. */
export function sanitizeAiFilm(raw: unknown, idea: string, o: IdeaOptions = {}): Partial<Film> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { title?: unknown; scenes?: unknown[] };
  const real = ideaNumbers(idea);
  const scenes: FilmScene[] = [];
  for (const [i, s] of (Array.isArray(r.scenes) ? r.scenes : []).slice(0, 14).entries()) {
    if (!s || typeof s !== 'object') continue;
    const clip = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined);
    const x = s as Record<string, unknown>;
    const cand = {
      id: `e${i}`, kind: x.kind, title: clip(x.title, 140), subtitle: clip(x.subtitle, 200), text: clip(x.text, 400), cta: clip(x.cta, 40), price: clip(x.price, 24), oldPrice: clip(x.oldPrice, 24), prefix: clip(x.prefix, 8), suffix: clip(x.suffix, 12), voice: o.voice ? clip(x.voice, 400) : undefined,
      items: Array.isArray(x.items) ? x.items.filter((y) => typeof y === 'string' && y.trim()).slice(0, 6).map((y) => String(y).slice(0, 90)) : undefined,
      items2: Array.isArray(x.items2) ? x.items2.filter((y) => typeof y === 'string' && y.trim()).slice(0, 6).map((y) => String(y).slice(0, 90)) : undefined,
      value: typeof x.value === 'number' && Number.isFinite(x.value) ? x.value : undefined,
      data: Array.isArray(x.data) ? x.data.filter((d) => d && typeof (d as { value?: unknown }).value === 'number').slice(0, 8).map((d) => ({ label: String((d as { label?: unknown }).label ?? '').slice(0, 24), value: (d as { value: number }).value })) : undefined,
    };
    const p = FilmScene.safeParse(cand);
    if (!p.success) continue;
    const sc = p.data;
    // Datos inventados: salen marcados «Ejemplo» (o se quitan si es un precio).
    const nums = [sc.value, ...(sc.data ?? []).map((d) => d.value)].filter((v): v is number => typeof v === 'number');
    if (nums.some((v) => !real.has(v))) sc.example = true;
    if ((sc.price && !/\d/.test(idea)) || sc.kind === 'cita') sc.example = true;
    // Sin números en la idea, las escenas de datos sobran (serían inventadas); el logo, sin marca, también.
    if (!/\d/.test(idea) && ['cifra', 'dona', 'barras', 'linea', 'precio'].includes(sc.kind)) continue;
    if (sc.kind === 'logo' && !o.brandName) continue;
    const textNums = [sc.title, sc.subtitle, sc.text, ...(sc.items ?? []), ...(sc.items2 ?? [])].join(' ').match(/\d[\d.,]*/g) ?? [];
    if (textNums.some((x) => !real.has(Number(x.replace(/\./g, '').replace(',', '.'))))) sc.example = true;
    scenes.push(sc);
  }
  // Estructura: una sola portada (al inicio), nada después del cierre y no más escenas de las que caben.
  let clean = scenes.filter((sc, i) => sc.kind !== 'portada' || i === 0);
  const seen = new Set<string>();
  clean = clean.filter((sc) => { const k = `${sc.kind}|${sc.title ?? sc.text ?? ''}`.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  const ctaAt = clean.findIndex((sc) => sc.kind === 'cta');
  if (ctaAt >= 0) clean = [...clean.slice(0, ctaAt + 1), ...clean.slice(ctaAt + 1).filter((sc) => sc.kind === 'logo').slice(0, 1)];
  const max = Math.max(4, Math.round((o.duration ?? 25) / 3.6));
  if (clean.length > max) { const tail = clean.slice(ctaAt >= 0 ? clean.findIndex((sc) => sc.kind === 'cta') : clean.length); clean = [...clean.slice(0, max - tail.length), ...tail]; }
  scenes.splice(0, scenes.length, ...clean);
  if (scenes.length < 2) throw new Error('La IA no devolvió escenas válidas.');
  // Cierre: si no termina en llamada a la acción o logo, se agrega.
  if (!['cta', 'logo'].includes(scenes[scenes.length - 1].kind)) scenes.push({ id: 'cierre', kind: 'cta', title: 'Escríbenos hoy', cta: 'Más información' });
  if (o.brandName && !scenes.some((s) => s.kind === 'logo')) scenes.push({ id: 'logo', kind: 'logo', title: o.brandName });
  if (o.voice) for (const s of scenes) s.voice ??= voiceLine(s);
  return { title: typeof r.title === 'string' && r.title.trim() ? r.title.trim().slice(0, 80) : subjectOf(idea), idea, brief: shortBrief(idea), scenes };
}

/**
 * Escribe el guion de la idea. `auto` usa la IA local si está lista; si no, la plantilla.
 * Si la IA elegida falla, cae a la plantilla y lo dice en `note`.
 */
export async function ideaToFilm(idea: string, o: IdeaOptions = {}): Promise<{ film: Partial<Film>; note?: string }> {
  if (!idea?.trim()) throw new Error('Escribe la idea del video.');
  const base: Partial<Film> = {
    style: o.style && (MOTION_STYLES[o.style] || o.style.startsWith('propio-')) ? o.style : 'editorial',
    format: o.format && FILM_FORMATS[o.format] ? o.format : '9:16',
    target: o.duration ?? 25,
    voice: { enabled: Boolean(o.voice) },
    brand: o.brandName ? { name: o.brandName } : {},
  };
  const mode = o.ia ?? 'auto';
  const { system, user } = writerPrompt(idea, o);
  const tryLocal = async () => {
    o.onProgress?.('La IA local está escribiendo el guion…');
    return { ...sanitizeAiFilm(await llmJson(system, user, SCHEMA, { temperature: 0.6, timeoutMs: 240_000 }), idea, o), writer: 'local' as const };
  };
  const tryClaude = async () => {
    o.onProgress?.('Claude está escribiendo el guion…');
    return { ...sanitizeAiFilm(await claudeJson(system, user), idea, o), writer: 'claude' as const };
  };
  let written: Partial<Film> | null = null;
  let note: string | undefined;
  try {
    if (mode === 'local' || (mode === 'auto' && (await llmReady()))) written = await tryLocal();
    else if (mode === 'claude') written = await tryClaude();
  } catch (e) {
    note = `No se pudo usar la IA (${e instanceof Error ? e.message : e}); salió con la plantilla.`;
  }
  written ??= templateFilm(idea, o);
  return { film: { ...base, ...written }, note };
}
