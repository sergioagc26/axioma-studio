import React from 'react';
import { Img, OffthreadVideo } from 'remotion';
import type { MotionStyle } from '@axioma/schema';
import { alpha } from './kit.ts';

/** Foto o video de media/; sin archivo, un recuadro con el aviso (nunca una imagen inventada). */
export const Media: React.FC<{ src?: string; video?: boolean; st: MotionStyle; u: number; label?: string; fit?: 'cover' | 'contain'; style?: React.CSSProperties }> = ({ src, video, st, u, label, fit = 'cover', style }) => {
  const box: React.CSSProperties = { width: '100%', height: '100%', objectFit: fit, display: 'block', ...style };
  if (src && video) return <OffthreadVideo src={src} muted style={box} />;
  if (src) return <Img src={src} style={box} />;
  return (
    <div style={{ ...box, display: 'flex', alignItems: 'center', justifyContent: 'center', background: `repeating-linear-gradient(45deg, ${alpha(st.colors.primary, 0.12)} 0 ${18 * u}px, ${alpha(st.colors.primary, 0.05)} ${18 * u}px ${36 * u}px)`, color: st.colors.muted, fontFamily: 'Inter, sans-serif', fontSize: 34 * u, fontWeight: 600, textAlign: 'center', padding: 20 * u }}>
      {label ?? 'Aquí va tu imagen'}
    </div>
  );
};

/** Celular o portátil con la pantalla dada. */
export const Device: React.FC<{ kind: 'celular' | 'portatil'; u: number; children: React.ReactNode; scale?: number }> = ({ kind, u, children, scale = 1 }) => {
  const k = u * scale;
  if (kind === 'portatil') {
    const w = 900 * k;
    const h = 560 * k;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div style={{ width: w, height: h, padding: 18 * k, borderRadius: 26 * k, background: '#111214', boxShadow: `0 ${40 * k}px ${90 * k}px rgba(0,0,0,0.45), inset 0 0 0 ${3 * k}px #2a2b2f` }}>
          <div style={{ width: '100%', height: '100%', borderRadius: 8 * k, overflow: 'hidden', background: '#000' }}>{children}</div>
        </div>
        <div style={{ width: w * 1.16, height: 30 * k, marginTop: -2 * k, borderRadius: `0 0 ${26 * k}px ${26 * k}px`, background: 'linear-gradient(180deg, #d4d6db, #9ea1a8)', boxShadow: `0 ${20 * k}px ${40 * k}px rgba(0,0,0,0.35)` }} />
      </div>
    );
  }
  const w = 470 * k;
  const h = 960 * k;
  return (
    <div style={{ width: w, height: h, padding: 16 * k, borderRadius: 74 * k, background: '#0d0e10', boxShadow: `0 ${50 * k}px ${100 * k}px rgba(0,0,0,0.5), inset 0 0 0 ${4 * k}px #2c2d31`, position: 'relative' }}>
      <div style={{ width: '100%', height: '100%', borderRadius: 60 * k, overflow: 'hidden', background: '#000' }}>{children}</div>
      <div style={{ position: 'absolute', top: 34 * k, left: '50%', width: 130 * k, height: 36 * k, marginLeft: -65 * k, borderRadius: 20 * k, background: '#000' }} />
    </div>
  );
};
