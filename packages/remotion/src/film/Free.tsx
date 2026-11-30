import React from 'react';
import { AbsoluteFill, Easing, interpolate, spring } from 'remotion';
import type { SceneProps } from './kit.ts';
import { rand, upper } from './kit.ts';

/**
 * Escena «libre»: una animación escrita por la IA en TSX. El motor (freescene.ts) la revisa con
 * un analizador antes de usarla: solo nombres permitidos, sin `this`, sin import, sin acceso a
 * constructor ni prototipos. Aquí, además, corre sin red, disco ni eval (esos nombres quedan
 * vacíos) y solo puede dibujar etiquetas inofensivas, sin enlaces ni archivos externos.
 */
const TAGS = new Set(['div', 'span', 'p', 'b', 'i', 'strong', 'em', 'small', 'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'text', 'tspan', 'defs', 'linearGradient', 'radialGradient', 'stop', 'mask', 'clipPath', 'filter', 'feGaussianBlur', 'feOffset', 'feMerge', 'feMergeNode', 'feColorMatrix', 'feBlend']);
const BAD_PROP = /^(on[A-Z]|dangerouslySetInnerHTML$|href$|xlinkHref$|src$|srcSet$|action$|formAction$|ref$)/;
const okValue = (v: unknown) => typeof v !== 'string' || !/url\(\s*['"]?(?!#)|@import|javascript:|https?:|\/\//i.test(v);

function clean(props: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!props) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    if (BAD_PROP.test(k) || !okValue(v)) continue;
    if (k === 'style' && v && typeof v === 'object') {
      out.style = Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, sv]) => okValue(sv)));
    } else out[k] = v;
  }
  return out;
}

const h = (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => {
  if (typeof type === 'string' && !TAGS.has(type)) return null;
  if (typeof type !== 'string' && typeof type !== 'function' && type !== React.Fragment) return null;
  return React.createElement(type as never, clean(props) as never, ...(children as React.ReactNode[]));
};
const BLOCKED_KEYS = new Set(['constructor', '__proto__', 'prototype', 'caller', 'callee', 'arguments', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__']);
const __k = (k: unknown) => {
  if (typeof k === 'number') return k;
  if (typeof k === 'string' && !BLOCKED_KEYS.has(k)) return k;
  throw new Error('Acceso no permitido.');
};

const cache = new Map<string, React.FC<Record<string, unknown>> | null>();
function load(compiled: string): React.FC<Record<string, unknown>> | null {
  if (cache.has(compiled)) return cache.get(compiled)!;
  let comp: React.FC<Record<string, unknown>> | null = null;
  try {
    // eslint-disable-next-line no-new-func
    const factory = new Function('h', 'Fragment', '__k', 'interpolate', 'spring', 'Easing', 'random',
      'fetch', 'XMLHttpRequest', 'WebSocket', 'window', 'document', 'globalThis', 'self', 'eval', 'Function', 'importScripts', 'navigator', 'location', 'localStorage', 'sessionStorage', 'indexedDB', 'setTimeout', 'setInterval', 'Image', 'Worker', 'require', 'process',
      `${compiled}\nreturn typeof Escena === 'function' ? Escena : null;`);
    comp = factory(h, React.Fragment, __k, interpolate, spring, Easing, rand);
  } catch (e) {
    console.error('Escena libre inválida:', e);
  }
  cache.set(compiled, comp);
  return comp;
}

class Guard extends React.Component<{ fallback: React.ReactNode; children: React.ReactNode }, { bad: boolean }> {
  state = { bad: false };
  static getDerivedStateFromError() { return { bad: true }; }
  componentDidCatch(e: unknown) { console.error('Escena libre falló:', e); }
  render() { return this.state.bad ? this.props.fallback : this.props.children; }
}

export const FreeScene: React.FC<SceneProps> = (p) => {
  const fallback = (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', color: p.st.colors.text, fontFamily: p.heading, fontSize: 90 * p.u, textAlign: 'center', padding: 80 * p.u }}>{upper(p.st, p.s.title) || ' '}</AbsoluteFill>
  );
  const Comp = p.s.compiled ? load(p.s.compiled) : null;
  if (!Comp) return fallback;
  return (
    <Guard fallback={fallback}>
      <AbsoluteFill style={{ fontFamily: p.heading, color: p.st.colors.text }}>
        <Comp frame={p.f} fps={p.fps} dur={p.dur} width={p.W} height={p.H} u={p.u} colors={{ ...p.st.colors }} fonts={{ heading: p.heading, body: p.body }} title={p.s.title ?? ''} text={p.s.text ?? ''} items={[...(p.s.items ?? [])]} />
      </AbsoluteFill>
    </Guard>
  );
};
