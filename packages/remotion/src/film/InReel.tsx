import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import type { Brand, MotionStyle } from '@axioma/schema';
import { MOTION_STYLES } from '@axioma/schema';
import { Background } from './Background.tsx';
import { Leaks } from './Leaks.tsx';
import { alpha } from './kit.ts';

/** Estilo de motion graphics con los colores de la marca del reel. */
export function reelStyle(brand: Brand): MotionStyle {
  const base = MOTION_STYLES.tecnologico;
  return { ...base, colors: { ...base.colors, primary: brand.primary, secondary: brand.secondary } };
}

/**
 * Fondo «Pro» para los gráficos del reel: aurora en movimiento con los colores de la marca, una
 * rejilla suave y un panel de cristal detrás del gráfico.
 */
export const ProBackdrop: React.FC<{ brand: Brand; width: number; height: number }> = ({ brand, width, height }) => {
  const f = useCurrentFrame();
  const st = reelStyle(brand);
  const u = Math.min(width, height) / 1080;
  return (
    <AbsoluteFill>
      <Background kind="aurora" st={st} W={width} H={height} u={u} />
      <AbsoluteFill style={{ backgroundImage: `linear-gradient(${alpha('#FFFFFF', 0.04)} 1px, transparent 1px), linear-gradient(90deg, ${alpha('#FFFFFF', 0.04)} 1px, transparent 1px)`, backgroundSize: `${60 * u}px ${60 * u}px`, backgroundPosition: `0 ${(f * 0.8) % 60}px` }} />
      <div style={{ position: 'absolute', left: '6%', right: '6%', top: '22%', bottom: '24%', borderRadius: 40 * u, background: alpha('#FFFFFF', 0.06), border: `${2 * u}px solid ${alpha('#FFFFFF', 0.12)}`, boxShadow: `0 ${30 * u}px ${80 * u}px rgba(0,0,0,0.35)`, backdropFilter: 'blur(14px)' }} />
    </AbsoluteFill>
  );
};

/** Destellos de luz en los cambios de escena del reel. */
export const ReelLeaks: React.FC<{ frames: number[]; fps: number; brand: Brand }> = ({ frames, fps, brand }) => (
  <Leaks frames={frames} fps={fps} color={brand.primary} color2={brand.secondary} strength={0.7} />
);
