import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import type { FilmBackground, MotionStyle } from '@axioma/schema';
import { alpha, isLight, rand } from './kit.ts';

/** Los 9 fondos animados. `seed` cambia la posición para que dos escenas no se vean iguales. */
export const Background: React.FC<{ kind: FilmBackground; st: MotionStyle; W: number; H: number; u: number; seed?: number }> = ({ kind, st, W, H, u, seed = 0 }) => {
  const f = useCurrentFrame() + seed * 37;
  const c = st.colors;
  const light = isLight(c.bg);
  const base: React.CSSProperties = { background: c.bg, overflow: 'hidden' };

  if (kind === 'liso') {
    return <AbsoluteFill style={{ ...base, background: `radial-gradient(ellipse at 50% 35%, ${c.bg2} 0%, ${c.bg} 70%)` }} />;
  }
  if (kind === 'degradado') {
    const a = (f * 0.6 + seed * 40) % 360;
    return <AbsoluteFill style={{ ...base, background: `linear-gradient(${a}deg, ${c.bg} 0%, ${c.bg2} 45%, ${alpha(c.primary, light ? 0.35 : 0.45)} 100%)` }} />;
  }
  if (kind === 'aurora' || kind === 'malla') {
    const blobs = kind === 'aurora' ? [c.primary, c.secondary, c.bg2, c.primary] : light ? [c.bg2, c.primary, c.bg2, c.primary] : [c.bg2, c.primary, c.secondary, c.bg2];
    return (
      <AbsoluteFill style={base}>
        {blobs.map((col, i) => {
          const x = 50 + Math.sin(f / (70 + i * 13) + i * 2 + seed) * 32;
          const y = 50 + Math.cos(f / (90 + i * 11) + i * 1.3 + seed) * 30;
          const size = (kind === 'aurora' ? 0.9 : 1.2) * Math.max(W, H);
          return <div key={i} style={{ position: 'absolute', left: `${x}%`, top: `${y}%`, width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2, borderRadius: '50%', background: `radial-gradient(circle, ${alpha(col, kind === 'aurora' ? (light ? 0.3 : 0.55) : light ? 0.2 : 0.45)} 0%, transparent 62%)`, filter: `blur(${40 * u}px)` }} />;
        })}
      </AbsoluteFill>
    );
  }
  if (kind === 'rejilla') {
    const cell = 90 * u;
    const off = (f * 2.2 * u) % cell;
    return (
      <AbsoluteFill style={{ ...base, background: `linear-gradient(180deg, ${c.bg} 0%, ${c.bg2} 100%)` }}>
        <div style={{ position: 'absolute', left: '-50%', right: '-50%', top: '48%', bottom: '-30%', transform: 'perspective(600px) rotateX(62deg)', transformOrigin: '50% 0%', backgroundImage: `linear-gradient(${alpha(c.primary, 0.55)} ${2 * u}px, transparent ${2 * u}px), linear-gradient(90deg, ${alpha(c.primary, 0.55)} ${2 * u}px, transparent ${2 * u}px)`, backgroundSize: `${cell}px ${cell}px`, backgroundPosition: `0 ${off}px`, maskImage: 'linear-gradient(180deg, transparent, #000 40%)', WebkitMaskImage: 'linear-gradient(180deg, transparent, #000 40%)' }} />
        <div style={{ position: 'absolute', left: 0, right: 0, top: '38%', height: '20%', background: `radial-gradient(ellipse at 50% 60%, ${alpha(c.secondary, 0.45)}, transparent 65%)`, filter: `blur(${20 * u}px)` }} />
        <div style={{ position: 'absolute', inset: 0, backgroundImage: `linear-gradient(${alpha(c.text, 0.04)} 1px, transparent 1px), linear-gradient(90deg, ${alpha(c.text, 0.04)} 1px, transparent 1px)`, backgroundSize: `${cell / 2}px ${cell / 2}px` }} />
      </AbsoluteFill>
    );
  }
  if (kind === 'particulas') {
    const n = 46;
    return (
      <AbsoluteFill style={{ ...base, background: `radial-gradient(ellipse at 50% 30%, ${c.bg2}, ${c.bg} 75%)` }}>
        {Array.from({ length: n }, (_, i) => {
          const r = rand(i + seed * 100);
          const size = (4 + rand(i * 3 + 1) * 14) * u;
          const speed = 0.4 + rand(i * 7) * 1.4;
          const y = ((rand(i * 5) * (H + 200) - f * speed * u * 2) % (H + 200) + (H + 200)) % (H + 200) - 100;
          const x = r * W + Math.sin(f / 40 + i) * 20 * u;
          const col = i % 3 === 0 ? c.secondary : c.primary;
          return <div key={i} style={{ position: 'absolute', left: x, top: y, width: size, height: size, borderRadius: '50%', background: col, opacity: 0.25 + rand(i * 11) * 0.55, boxShadow: `0 0 ${size * 2}px ${col}` }} />;
        })}
      </AbsoluteFill>
    );
  }
  if (kind === 'rayos') {
    const a = f * 0.25 + seed * 20;
    const rays = Array.from({ length: 16 }, (_, i) => `${i % 2 ? alpha(c.primary, light ? 0.14 : 0.22) : 'transparent'} ${i * 22.5}deg ${(i + 1) * 22.5}deg`).join(', ');
    return (
      <AbsoluteFill style={{ ...base, background: `radial-gradient(circle at 50% 50%, ${c.bg2}, ${c.bg} 70%)` }}>
        <div style={{ position: 'absolute', left: '50%', top: '50%', width: Math.max(W, H) * 2, height: Math.max(W, H) * 2, marginLeft: -Math.max(W, H), marginTop: -Math.max(W, H), background: `conic-gradient(from ${a}deg, ${rays})`, maskImage: 'radial-gradient(circle, #000 10%, transparent 60%)', WebkitMaskImage: 'radial-gradient(circle, #000 10%, transparent 60%)' }} />
      </AbsoluteFill>
    );
  }
  if (kind === 'ondas') {
    const waves = [c.primary, c.secondary, c.bg2, c.primary];
    return (
      <AbsoluteFill style={{ ...base, background: `linear-gradient(180deg, ${c.bg} 0%, ${c.bg2} 100%)` }}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', inset: 0 }}>
          {waves.map((col, k) => {
            const yb = H * (0.62 + k * 0.08);
            const amp = (40 + k * 18) * u;
            const pts = Array.from({ length: 41 }, (_, i) => {
              const x = (i / 40) * W;
              const y = yb + Math.sin(i / 4 + f / (24 + k * 6) + k + seed) * amp;
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            });
            return <polygon key={k} points={`0,${H} ${pts.join(' ')} ${W},${H}`} fill={alpha(col, 0.16 + k * 0.05)} />;
          })}
        </svg>
      </AbsoluteFill>
    );
  }
  // formas
  const shapes = Array.from({ length: 9 }, (_, i) => i);
  return (
    <AbsoluteFill style={{ ...base, background: `radial-gradient(ellipse at 30% 20%, ${c.bg2}, ${c.bg} 70%)` }}>
      {shapes.map((i) => {
        const size = (120 + rand(i + seed * 9) * 260) * u;
        const side = rand(i * 2 + seed) < 0.5 ? rand(i * 7 + seed) * 0.22 : 0.78 + rand(i * 7 + seed) * 0.22;
        const x = side * W - size / 2 + Math.sin(f / 50 + i) * 30 * u;
        const y = rand(i * 3 + 5 + seed) * H - size / 2 + Math.cos(f / 60 + i) * 40 * u;
        const col = light ? [c.primary, c.primary, c.secondary][i % 3] : [c.primary, c.secondary, c.bg2][i % 3];
        const kind2 = i % 3;
        return (
          <div key={i} style={{ position: 'absolute', left: x, top: y, width: size, height: size, transform: `rotate(${f * (i % 2 ? 0.4 : -0.3) + i * 30}deg)`, opacity: light ? 0.13 : 0.2 }}>
            {kind2 === 0 ? <div style={{ width: '100%', height: '100%', borderRadius: '50%', border: `${10 * u}px solid ${col}` }} />
              : kind2 === 1 ? <div style={{ width: '100%', height: '100%', borderRadius: size * 0.22, background: col }} />
              : <svg viewBox="0 0 100 100" width="100%" height="100%"><polygon points="50,6 94,90 6,90" fill={col} /></svg>}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

/** Grano de película y viñeta. */
export const Finish: React.FC<{ grain: boolean; vignette: boolean; light: boolean }> = ({ grain, vignette, light }) => {
  const f = useCurrentFrame();
  return (
    <>
      {vignette ? <AbsoluteFill style={{ background: `radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,${light ? 0.18 : 0.5}) 100%)`, pointerEvents: 'none' }} /> : null}
      {grain ? (
        <AbsoluteFill style={{ opacity: light ? 0.08 : 0.12, mixBlendMode: 'overlay', pointerEvents: 'none' }}>
          <svg width="100%" height="100%">
            <filter id={`g${f % 6}`}><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={f % 6} /></filter>
            <rect width="100%" height="100%" filter={`url(#g${f % 6})`} />
          </svg>
        </AbsoluteFill>
      ) : null}
    </>
  );
};
