import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { alpha, clamp } from './kit.ts';

/**
 * Destello de luz (light leak) centrado en el cuadro `at`: sube rápido, baja despacio. Va con
 * mezcla «screen», así que solo aclara: nunca tapa lo que hay debajo.
 */
export const Leak: React.FC<{ at: number; len: number; color: string; color2: string; seed?: number; strength?: number }> = ({ at, len, color, color2, seed = 0, strength = 1 }) => {
  const f = useCurrentFrame();
  const t = f - at;
  if (t < -len * 0.35 || t > len) return null;
  const o = interpolate(t, [-len * 0.35, 0, len], [0, 1, 0], clamp) * strength;
  const x = 20 + ((seed * 37) % 60) + t * 0.6;
  return (
    <AbsoluteFill style={{ mixBlendMode: 'screen', pointerEvents: 'none', opacity: o }}>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 60% 45% at ${x}% ${30 + ((seed * 23) % 40)}%, ${alpha(color, 0.85)}, transparent 70%)` }} />
      <AbsoluteFill style={{ background: `linear-gradient(${110 + (seed % 4) * 20}deg, transparent 30%, ${alpha(color2, 0.55)} 50%, transparent 70%)`, transform: `translateX(${(t / len) * 30 - 10}%)` }} />
      <AbsoluteFill style={{ background: `radial-gradient(circle at ${100 - x}% 80%, ${alpha('#FFFFFF', 0.35)}, transparent 40%)` }} />
    </AbsoluteFill>
  );
};

/** Destellos en una lista de cuadros (cambios de escena). */
export const Leaks: React.FC<{ frames: number[]; fps: number; color: string; color2: string; strength?: number }> = ({ frames, fps, color, color2, strength = 0.8 }) => (
  <>
    {frames.map((at, i) => <Leak key={i} at={at} len={Math.round(fps * 0.7)} color={color} color2={color2} seed={i + 1} strength={strength} />)}
  </>
);
