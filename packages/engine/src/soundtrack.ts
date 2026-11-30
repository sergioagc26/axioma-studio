import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FilmCue, FilmMood, FilmSfx } from '@axioma/schema';
import { ffmpeg } from './exec.ts';

/**
 * Banda sonora 100 % por código: música sintetizada muestra a muestra según el ambiente y efectos
 * (pop, impacto, barrido, campana, subida). Sin grabaciones de terceros ni licencias. Usa los
 * mismos cuadros que la imagen (los cues salen de planFilm), así que todo coincide.
 */
export const SR = 48000;
const TAU = Math.PI * 2;

/** Ruido determinista (misma película → mismo sonido). */
function noiseGen(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 7;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 4294967296) * 2 - 1;
  };
}
const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);
const env = (t: number, d: number, a = 0.004) => Math.min(1, t / a) * Math.exp(-t / d);
const gen = (len: number, fn: (t: number, i: number) => number) => Float32Array.from({ length: Math.ceil(len * SR) }, (_, i) => fn(i / SR, i));

function add(buf: Float32Array, at: number, x: Float32Array, gain = 1) {
  const s0 = Math.round(at * SR);
  for (let i = 0; i < x.length; i++) {
    const j = s0 + i;
    if (j >= 0 && j < buf.length) buf[j] += x[i] * gain;
  }
}

// ---------- Instrumentos ----------
function sweep(len: number, from: number, to: number, speed: number, d: number) {
  let ph = 0;
  return gen(len, (t) => {
    ph += (TAU * (to + (from - to) * Math.exp(-t * speed))) / SR;
    return Math.sin(ph) * env(t, d);
  });
}
const kick = () => sweep(0.4, 165, 46, 32, 0.13);
function hat(rnd: () => number, d = 0.014) {
  let prev = 0;
  return gen(0.07, (t) => {
    const x = rnd();
    const hp = x - prev;
    prev = x;
    return hp * 0.5 * env(t, d);
  });
}
function clap(rnd: () => number) {
  let low = 0;
  return gen(0.24, (t) => {
    const x = rnd();
    low += 0.25 * (x - low);
    // Tres golpes muy juntos, como palmas.
    const burst = t < 0.03 ? (Math.floor(t / 0.01) % 2 ? 0.6 : 1) : 1;
    return (x - low) * env(t, 0.055) * burst;
  });
}
/** Tono con armónicos: harm controla lo brillante (0 = seno puro). */
function tone(note: number, len: number, d: number, harm = 0.25, attack = 0.004) {
  const f = midi(note);
  return gen(len, (t) => (Math.sin(TAU * f * t) + harm * Math.sin(TAU * f * 2 * t) + harm * 0.4 * Math.sin(TAU * f * 3 * t)) * env(t, d, attack) * Math.min(1, (len - t) / 0.03));
}
/** Colchón suave: varias voces un poco desafinadas. */
function pad(notes: number[], len: number) {
  return gen(len, (t) => {
    let v = 0;
    for (const n of notes) {
      const f = midi(n);
      v += Math.sin(TAU * f * t) + 0.5 * Math.sin(TAU * f * 1.003 * t) + 0.25 * Math.sin(TAU * f * 2.001 * t);
    }
    const a = Math.min(1, t / 0.35) * Math.min(1, (len - t) / 0.4);
    return (v / notes.length) * a * 0.5;
  });
}
function bell(note: number) {
  const f = midi(note);
  return gen(1.4, (t) => (Math.sin(TAU * f * t) + 0.5 * Math.sin(TAU * f * 2.76 * t) * Math.exp(-t * 3) + 0.25 * Math.sin(TAU * f * 5.4 * t) * Math.exp(-t * 6)) * env(t, 0.45));
}

// ---------- Efectos ----------
export function sfxSamples(kind: FilmSfx, seed = 3): Float32Array {
  const rnd = noiseGen(seed);
  if (kind === 'pop') return sweep(0.16, 950, 420, 42, 0.035);
  if (kind === 'impacto') {
    const body = sweep(0.8, 220, 38, 16, 0.24);
    const n = gen(0.8, (t) => rnd() * env(t, 0.05));
    return body.map((v, i) => v + n[i] * 0.5);
  }
  if (kind === 'campana') {
    const a = bell(84);
    const b = bell(91);
    return a.map((v, i) => v * 0.6 + (b[i] ?? 0) * 0.35);
  }
  if (kind === 'subida') {
    let low = 0;
    let ph = 0;
    return gen(0.9, (t) => {
      const k = t / 0.9;
      low += (0.02 + 0.5 * k * k) * (rnd() - low);
      ph += (TAU * (200 + 1400 * k * k)) / SR;
      return (low * 0.9 + Math.sin(ph) * 0.15) * k * k * Math.min(1, (0.9 - t) / 0.03);
    });
  }
  // barrido
  let low = 0;
  return gen(0.45, (t) => {
    const w = Math.sin((Math.PI * t) / 0.45) ** 2;
    low += (0.02 + 0.3 * w) * (rnd() - low);
    return low * w * 1.4;
  });
}

// ---------- Música por ambiente ----------
/** Progresiones (notas MIDI de cada acorde) por ambiente; la semilla elige una. */
const PROGS: Record<FilmMood, number[][][]> = {
  energico: [[[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], [[52, 55, 59], [48, 52, 55], [55, 59, 62], [50, 53, 57]]],
  tech: [[[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55]], [[45, 48, 52], [41, 45, 48], [43, 47, 50], [40, 43, 47]]],
  inspirador: [[[48, 52, 55], [55, 59, 62], [57, 60, 64], [53, 57, 60]], [[53, 57, 60], [48, 52, 55], [55, 59, 62], [57, 60, 64]]],
  elegante: [[[50, 54, 57, 61], [55, 59, 62, 66], [52, 55, 59, 62], [57, 61, 64, 67]], [[48, 52, 55, 59], [53, 57, 60, 64], [50, 53, 57, 60], [55, 59, 62, 65]]],
};

export function synthMusic(mood: FilmMood, bpm: number, seconds: number, seed = 1): Float32Array {
  const N = Math.ceil(seconds * SR);
  const out = new Float32Array(N);
  const rnd = noiseGen(seed * 31 + 5);
  const beat = 60 / bpm;
  const prog = PROGS[mood][seed % PROGS[mood].length];
  const arp = [0, 1, 2, 1, 2, 0, 1, 2];
  for (let b = 0; b * beat < seconds; b++) {
    const t = b * beat;
    const bar = Math.floor(b / 4);
    const chord = prog[bar % prog.length];
    const intro = b < 4; // el primer compás entra sin batería: deja respirar la portada
    if (mood === 'energico') {
      if (!intro) add(out, t, kick(), 0.8);
      if (!intro && b % 2 === 1) add(out, t, clap(rnd), 0.38);
      add(out, t + beat / 2, hat(rnd), 0.32);
      add(out, t + beat / 2, tone(chord[0] - 24, beat / 2, 0.16, 0.5), 0.42);
      if (b % 4 === 0) add(out, t, pad(chord, beat * 4), 0.13);
      for (let s = 0; s < 2; s++) add(out, t + (s * beat) / 2, tone(chord[arp[(b * 2 + s) % 8] % chord.length] + 12, beat / 2, 0.08, 0.35), 0.11);
    } else if (mood === 'tech') {
      if (!intro) add(out, t, kick(), 0.65);
      for (let s = 0; s < 4; s++) add(out, t + (s * beat) / 4, hat(rnd, 0.008), s % 2 ? 0.14 : 0.22);
      if (!intro && b % 2 === 1) add(out, t, clap(rnd), 0.22);
      add(out, t, tone(chord[0] - 24, beat * 0.9, 0.3, 0.6), 0.34);
      if (b % 4 === 0) add(out, t, pad(chord.map((n) => n + 12), beat * 4), 0.1);
      for (let s = 0; s < 4; s++) add(out, t + (s * beat) / 4, tone(chord[arp[(b * 4 + s) % 8] % chord.length] + 24, beat / 4, 0.05, 0.7), 0.06);
    } else if (mood === 'inspirador') {
      if (!intro && b % 2 === 0) add(out, t, kick(), 0.5);
      add(out, t + beat / 2, hat(rnd, 0.02), 0.12);
      if (b % 4 === 0) {
        add(out, t, pad(chord, beat * 4), 0.16);
        add(out, t, tone(chord[0] - 12, beat * 4, 1.2, 0.2), 0.3);
      }
      // Piano: acorde partido.
      add(out, t, tone(chord[b % chord.length] + 12, beat * 1.5, 0.45, 0.3), 0.14);
    } else {
      // elegante: sin batería, colchón y campanitas.
      if (b % 4 === 0) {
        add(out, t, pad(chord, beat * 4.2), 0.2);
        add(out, t, tone(chord[0] - 12, beat * 4, 1.6, 0.1, 0.05), 0.28);
      }
      if (b % 2 === 1) add(out, t, bell(chord[(b >> 1) % chord.length] + 12), 0.07);
      add(out, t + beat / 2, hat(rnd, 0.03), 0.05);
    }
  }
  // Entrada y salida suaves.
  const fi = Math.round(0.05 * SR);
  for (let i = 0; i < fi && i < N; i++) out[i] *= i / fi;
  const fo = Math.min(N, Math.round(0.9 * SR));
  for (let i = 0; i < fo; i++) out[N - 1 - i] *= i / fo;
  return out;
}

/** Lee cualquier audio como muestras mono a 48 kHz. */
export async function decodeMono(file: string): Promise<Float32Array> {
  const tmp = `${file}.${process.pid}.${Date.now()}.f32`;
  try {
    await ffmpeg(['-i', file, '-vn', '-ac', '1', '-ar', String(SR), '-f', 'f32le', tmp]);
    const b = await readFile(tmp);
    return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.byteLength / 4)).slice();
  } finally {
    await rm(tmp, { force: true });
  }
}

/** WAV estéreo 16 bits con las muestras mono duplicadas. */
export function wavBuffer(x: Float32Array): Buffer {
  const N = x.length;
  const b = Buffer.alloc(44 + N * 4);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + N * 4, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(2, 22);
  b.writeUInt32LE(SR, 24);
  b.writeUInt32LE(SR * 4, 28);
  b.writeUInt16LE(4, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(N * 4, 40);
  for (let i = 0; i < N; i++) {
    const v = Math.round(Math.max(-1, Math.min(1, x[i])) * 32767);
    b.writeInt16LE(v, 44 + i * 4);
    b.writeInt16LE(v, 46 + i * 4);
  }
  return b;
}

export interface SoundtrackInput {
  seconds: number;
  fps: number;
  bpm: number;
  mood: FilmMood;
  seed?: number;
  cues: FilmCue[];
  /** Voz en off: cada archivo empieza en su cuadro. */
  voices?: { frame: number; file: string }[];
  /** Pista propia en lugar de la sintetizada. */
  musicFile?: string;
  musicVolume?: number;
  /** Sin música (solo efectos y voz). */
  noMusic?: boolean;
  out: string;
}

/**
 * Mezcla música, efectos y voz en un WAV. La música baja sola mientras habla la voz y el
 * conjunto se deja con margen (el render lo nivela a −14 LUFS).
 */
export async function buildSoundtrack(o: SoundtrackInput): Promise<{ out: string; peak: number }> {
  const N = Math.max(1, Math.ceil(o.seconds * SR));
  const music = new Float32Array(N);
  if (!o.noMusic) {
    if (o.musicFile && existsSync(o.musicFile)) {
      const m = await decodeMono(o.musicFile);
      for (let i = 0; i < N; i++) music[i] = m[i % Math.max(1, m.length)] ?? 0;
      const fo = Math.min(N, Math.round(1.2 * SR));
      for (let i = 0; i < fo; i++) music[N - 1 - i] *= i / fo;
    } else music.set(synthMusic(o.mood, o.bpm, o.seconds, o.seed ?? 1).subarray(0, N));
  }
  const sfx = new Float32Array(N);
  o.cues.forEach((c, i) => add(sfx, c.frame / o.fps, sfxSamples(c.sfx, i + 3), c.sfx === 'subida' ? 0.35 : c.sfx === 'impacto' ? 0.55 : 0.45));
  const voice = new Float32Array(N);
  for (const v of o.voices ?? []) {
    if (!existsSync(v.file)) continue;
    add(voice, v.frame / o.fps, await decodeMono(v.file), 1);
  }
  // Ducking: envolvente de la voz suavizada; la música baja a un 35 % mientras hay voz.
  const duck = new Float32Array(N);
  let e = 0;
  const att = Math.exp(-1 / (0.03 * SR));
  const rel = Math.exp(-1 / (0.35 * SR));
  for (let i = 0; i < N; i++) {
    const a = Math.abs(voice[i]) > 0.02 ? 1 : 0;
    e = a > e ? a + (e - a) * att : a + (e - a) * rel;
    duck[i] = 1 - 0.65 * e;
  }
  const vol = o.musicVolume ?? 0.55;
  const mix = new Float32Array(N);
  let peak = 0;
  for (let i = 0; i < N; i++) {
    mix[i] = music[i] * vol * duck[i] * 0.8 + sfx[i] + voice[i] * 1.1;
    peak = Math.max(peak, Math.abs(mix[i]));
  }
  // Techo a −1 dBFS con limitador suave.
  const ceil = 10 ** (-1 / 20);
  const gain = peak > 0 ? Math.min(4, (ceil * 0.95) / peak) : 1;
  const knee = ceil * 0.7;
  for (let i = 0; i < N; i++) {
    const v = mix[i] * gain;
    const a = Math.abs(v);
    mix[i] = a <= knee ? v : Math.sign(v) * (knee + (ceil - knee) * Math.tanh((a - knee) / (ceil - knee)));
  }
  await mkdir(path.dirname(o.out), { recursive: true });
  await writeFile(o.out, wavBuffer(mix));
  return { out: o.out, peak };
}
