import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { FILM_FORMATS, MOTION_STYLES, MOOD_BPM, SCENE_GROUPS, parseFilm, planFilm, readingSeconds, resolveMotionStyle } from '@axioma/schema';

const ws = mkdtempSync(path.join(os.tmpdir(), 'axioma-film-'));
vi.stubEnv('SE_WORKSPACE', ws);
const E = await import('../src/index.ts');

afterAll(() => rmSync(ws, { recursive: true, force: true }));

const base = () => parseFilm({ title: 'Prueba', style: 'editorial', target: 20, scenes: [
  { kind: 'portada', title: 'Cafetería con domicilios' },
  { kind: 'puntos', title: 'Lo que hay', items: ['Café', 'Postres', 'Domicilios'] },
  { kind: 'cta', title: 'Pide hoy', cta: 'Haz tu pedido' },
] });

describe('catálogos', () => {
  it('21 escenas, 8 estilos, 4 formatos', () => {
    expect(Object.values(SCENE_GROUPS).flat()).toHaveLength(21);
    expect(Object.keys(MOTION_STYLES)).toHaveLength(8);
    expect(Object.keys(FILM_FORMATS)).toHaveLength(4);
    expect(MOOD_BPM.energico).toBe(124);
  });
});

describe('reparto de cuadros', () => {
  it('cada escena dura al menos lo que se lee y no corta la voz', () => {
    const f = base();
    const st = resolveMotionStyle(f);
    const plan = planFilm(f, st, { [f.scenes[1].id]: 7 });
    expect(plan.scenes[1].durationInFrames / plan.fps).toBeGreaterThanOrEqual(7.4);
    plan.scenes.forEach((p, i) => expect(p.durationInFrames / plan.fps).toBeGreaterThanOrEqual(readingSeconds(f.scenes[i]) - 0.01));
    // Escenas seguidas, sin huecos.
    for (let i = 1; i < plan.scenes.length; i++) expect(plan.scenes[i].from).toBe(plan.scenes[i - 1].from + plan.scenes[i - 1].durationInFrames);
    expect(plan.durationInFrames).toBe(plan.scenes.at(-1)!.from + plan.scenes.at(-1)!.durationInFrames);
  });
  it('efectos de sonido en los cambios de escena y campana en la llamada a la acción', () => {
    const f = base();
    const plan = planFilm(f, resolveMotionStyle(f));
    expect(plan.cues.some((c) => c.sfx === 'campana')).toBe(true);
    expect(plan.cues.filter((c) => c.frame === plan.scenes[1].from)).toHaveLength(1);
  });
});

describe('escenas libres', () => {
  it('compila y prueba una escena segura', async () => {
    const js = await E.compileFreeScene('function Escena({ frame, colors, items }) { return <div style={{ color: colors.text }}>{items[frame % 3]}{Math.round(interpolate(frame, [0, 30], [0, 1]))}</div>; }');
    expect(js).toContain('__k(');
  });
  it.each([
    ['red', 'function Escena() { fetch("x"); return <div/>; }'],
    ['eval', 'function Escena() { eval("1"); return <div/>; }'],
    ['constructor', 'function Escena() { const f = (() => 1).constructor; return <div/>; }'],
    ['this', 'function Escena() { return this; }'],
    ['import', 'import fs from "fs"; function Escena() { return <div/>; }'],
    ['enlace', 'function Escena() { return <div style={{ background: "url(https://x.com/a.png)" }}/>; }'],
    ['sin Escena', 'function Otra() { return <div/>; }'],
  ])('bloquea: %s', async (_n, code) => {
    await expect(E.compileFreeScene(code)).rejects.toThrow();
  });
  it('bloquea constructor armado en vivo', async () => {
    await expect(E.compileFreeScene('function Escena() { const k = ["con", "structor"].join(""); const g = (() => 1)[k]; return <div/>; }')).rejects.toThrow(/Acceso no permitido|falla/);
  });
  it('corta un bucle infinito', async () => {
    await expect(E.compileFreeScene('function Escena() { while (true) {} return <div/>; }')).rejects.toThrow();
  });
});

describe('guion, cambios y deshacer', () => {
  it('la plantilla no inventa datos', () => {
    const f = E.templateFilm('Promo de una cafetería con domicilios');
    expect(f.title).toBe('Cafetería con domicilios');
    expect(f.scenes!.some((s) => ['cifra', 'dona', 'barras', 'linea', 'precio'].includes(s.kind))).toBe(false);
    expect(f.scenes!.at(-1)!.kind).toBe('cta');
  });
  it('lo que la IA inventa sale marcado como ejemplo', () => {
    const f = E.sanitizeAiFilm({ title: 'x', scenes: [{ kind: 'portada', title: 'Hola' }, { kind: 'cifra', value: 500, title: 'clientes' }, { kind: 'cifra', value: 20, title: 'años' }, { kind: 'titular', title: 'Llega en 30 minutos' }] }, 'Promo con 20 años de experiencia');
    expect(f.scenes![1].example).toBe(true);
    expect(f.scenes![2].example).toBeUndefined();
    expect(f.scenes![3].example).toBe(true);
    const sin = E.sanitizeAiFilm({ scenes: [{ kind: 'portada', title: 'A' }, { kind: 'dona', value: 93 }, { kind: 'logo', title: 'X' }, { kind: 'cta', title: 'Ya' }] }, 'Promo de café');
    expect(sin.scenes!.map((s) => s.kind)).toEqual(['portada', 'cta']);
    expect(f.scenes!.at(-1)!.kind).toBe('cta');
  });
  it('el guion de la IA queda con una portada, un cierre y sin repetir', () => {
    const f = E.sanitizeAiFilm({ scenes: [{ kind: 'portada', title: 'A' }, { kind: 'titular', title: 'B' }, { kind: 'cta', title: 'Pide', cta: 'Ya' }, { kind: 'portada', title: 'A' }, { kind: 'titular', title: 'B' }] }, 'idea');
    expect(f.scenes!.map((s) => s.kind)).toEqual(['portada', 'titular', 'cta']);
  });
  it('«¿Cambiamos algo?» entiende pedidos y se puede deshacer', async () => {
    const film = await E.createFilm({ ...base(), title: 'Cambios' });
    const r = await E.reviseFilm(film.id, 'Ponlo más rápido y con estilo lujo, formato 1:1', { ia: false });
    expect(r.film.style).toBe('lujo');
    expect(r.film.format).toBe('1:1');
    expect(r.film.pace).toBeGreaterThan(1);
    const t = await E.reviseFilm(film.id, 'cambia el título de la escena 3 a "Pide ya"', { ia: false });
    expect(t.film.scenes[2].title).toBe('Pide ya');
    await E.undoFilm(film.id);
    const u = await E.undoFilm(film.id);
    expect(u.film.style).toBe('editorial');
    expect(u.film.format).toBe('9:16');
    await expect(E.undoFilm(film.id)).rejects.toThrow(/No hay cambios/);
  });
  it('cambios rápidos', () => {
    const f = base();
    expect(E.quickChange(f, 'look').film.style).not.toBe('editorial');
    expect(E.quickChange(f, 'musica').film.music.mood).toBeDefined();
    expect(E.quickChange(f, 'calmado').film.pace).toBeLessThan(1);
  });
});

describe('estilos y plantilla de marca', () => {
  it('guarda un estilo propio y una plantilla de marca que se aplica al siguiente', async () => {
    const film = await E.createFilm({ ...base(), title: 'Marca', style: 'retro', styleOverride: { colors: { primary: '#123456' } } });
    const st = await E.saveMotionStyle('Mi retro', film);
    expect((await E.allMotionStyles())[st.id].colors.primary).toBe('#123456');
    await E.saveKit('acme', { name: 'Acme' });
    await E.saveBrandTemplate('acme', film);
    const next = await E.createFilm({ ...base(), title: 'Otro', style: 'minimal' }, { client: 'acme' });
    expect(next.style).toBe('retro');
    expect(next.brand.name).toBe('Acme');
    expect((await E.listBrands()).find((b) => b.id === 'acme')?.template).toBe(true);
  });
});

describe('control de calidad', () => {
  it('con menos de 8 no se entrega', async () => {
    const bad = parseFilm({ style: 'editorial', target: 20, music: { off: true, volume: 0, seed: 1 }, scenes: [
      { kind: 'cifra', value: 9, example: true, title: 'una cifra con un título larguísimo que nadie alcanza a leer jamás en pantalla' },
      { kind: 'cifra', value: 9, example: true }, { kind: 'cifra', value: 9, example: true },
    ] });
    const st = resolveMotionStyle({ ...bad, styleOverride: { colors: { text: '#EEEEEE', bg: '#FFFFFF' } } });
    const s = await E.evaluateFilm(bad, planFilm(bad, st), st);
    expect(s.pass).toBe(false);
    expect(s.total).toBeLessThan(8);
    const good = base();
    const g = await E.evaluateFilm(good, planFilm(good, resolveMotionStyle(good)), resolveMotionStyle(good));
    expect(g.pass).toBe(true);
  });
});

describe('sonido', () => {
  it('sintetiza música de cada ambiente sin silencio', () => {
    for (const mood of ['energico', 'tech', 'inspirador', 'elegante'] as const) {
      const m = E.synthMusic(mood, MOOD_BPM[mood], 4, 1);
      expect(m.length).toBe(4 * E.SR);
      expect(Math.max(...Array.from(m.subarray(E.SR, 3 * E.SR), Math.abs))).toBeGreaterThan(0.01);
    }
    expect(E.sfxSamples('campana').length).toBeGreaterThan(0);
  });
});

describe('b-roll animado', () => {
  it('con número hace una cifra; sin número, texto cinético', () => {
    expect(E.brollScene('Ganamos 1.500 clientes este año')).toMatchObject({ kind: 'cifra', value: 1500 });
    expect(E.brollScene('La constancia gana siempre').kind).toBe('cinetica');
  });
});
