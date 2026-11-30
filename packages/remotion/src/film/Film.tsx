import React from 'react';
import { AbsoluteFill, Audio, Sequence, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import type { FilmProps, FilmTransition } from '@axioma/schema';
import { loadLocalFont } from '../fonts/index.ts';
import { Background, Finish } from './Background.tsx';
import { Leaks } from './Leaks.tsx';
import { SCENES } from './scenes.tsx';
import { alpha, clamp, easeInOut, easeOut, isLight, type SceneProps } from './kit.ts';

/** Estilo de la capa que entra durante la transición (t de 0 a 1). */
function enter(kind: FilmTransition, t: number, u: number): React.CSSProperties {
  const e = easeOut(t);
  const io = easeInOut(t);
  switch (kind) {
    case 'fundido': return { opacity: io };
    case 'deslizar': return { transform: `translateX(${(1 - e) * 100}%)` };
    case 'barrido': return { clipPath: `inset(0 ${(1 - io) * 100}% 0 0)` };
    case 'giro': return { transform: `perspective(${2000 * u}px) rotateY(${(1 - e) * -80}deg)`, transformOrigin: '0% 50%', opacity: Math.min(1, t * 2) };
    case 'reloj': { const m = `conic-gradient(from 0deg at 50% 50%, #000 ${io * 360}deg, transparent ${io * 360}deg)`; return { maskImage: m, WebkitMaskImage: m }; }
    case 'iris': return { clipPath: `circle(${io * 80}% at 50% 50%)` };
    case 'zoom': return { transform: `scale(${1.5 - e * 0.5})`, opacity: Math.min(1, t * 1.6) };
    case 'latigazo': return { transform: `translateX(${(1 - e) * 110}%) skewX(${(1 - e) * -12}deg)`, filter: `blur(${(1 - e) * 26 * u}px)` };
    case 'golpe': return { transform: `scale(${1 + (1 - e) * 0.25}) translate(${Math.sin(t * 40) * (1 - t) * 18 * u}px, ${Math.cos(t * 33) * (1 - t) * 14 * u}px)`, opacity: Math.min(1, t * 4) };
    case 'persiana': { const m = `repeating-linear-gradient(90deg, #000 0 ${io * 10}%, transparent ${io * 10}% 10%)`; return { maskImage: m, WebkitMaskImage: m }; }
    default: return {};
  }
}

/** Una escena con su fondo, su transición de entrada y (opcional) desenfoque de movimiento. */
const Shot: React.FC<{ props: FilmProps; index: number; dur: number }> = ({ props, index, dur }) => {
  const f = useCurrentFrame();
  const { width: W, height: H, fps } = useVideoConfig();
  const { film, style: st, plan } = props;
  const p = plan.scenes[index];
  const s = film.scenes[index];
  const u = Math.min(W, H) / 1080;
  const heading = loadLocalFont(st.fonts.heading);
  const body = loadLocalFont(st.fonts.body);
  const Comp = SCENES[s.kind] ?? SCENES.titular;
  const t = p.inFrames ? interpolate(f, [0, p.inFrames], [0, 1], clamp) : 1;
  const sp: SceneProps = { s, f, dur, fps, st, u, W, H, wide: W > H, media: props.media, logoSrc: props.logoSrc, heading, body, film };
  // Al salir, un leve empuje hacia atrás mientras entra la siguiente.
  const out = f > dur ? interpolate(f, [dur, dur + 12], [1, 0.94], clamp) : 1;
  const blur = film.finish.motionBlur && p.inFrames && f < p.inFrames ? `blur(${(1 - t) * 6 * u}px)` : undefined;
  return (
    <AbsoluteFill style={{ ...enter(p.transition, t, u), overflow: 'hidden' }}>
      <AbsoluteFill style={{ transform: `scale(${out})`, filter: blur }}>
        <Background kind={p.background} st={st} W={W} H={H} u={u} seed={index} />
        <Comp {...sp} />
        {s.example ? (
          <div style={{ position: 'absolute', top: H * (W > H ? 0.05 : 0.08), right: W * 0.06, padding: `${8 * u}px ${18 * u}px`, borderRadius: 99, background: alpha('#000000', 0.55), color: '#fff', fontFamily: body, fontSize: 24 * u, fontWeight: 700, letterSpacing: '0.12em' }}>EJEMPLO</div>
        ) : null}
      </AbsoluteFill>
      {p.transition === 'golpe' && f < p.inFrames ? <AbsoluteFill style={{ background: '#fff', opacity: interpolate(f, [0, p.inFrames], [0.7, 0], clamp), mixBlendMode: 'screen' }} /> : null}
      {p.transition === 'barrido' && t < 1 ? <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${t * 100}%`, width: 14 * u, marginLeft: -7 * u, background: st.colors.primary, boxShadow: `0 0 ${40 * u}px ${st.colors.primary}` }} /> : null}
    </AbsoluteFill>
  );
};

/** La película completa: escenas, destellos, acabado y la banda sonora ya mezclada. */
export const Film: React.FC<FilmProps> = (props) => {
  const { film, style: st, plan } = props;
  const leaks = film.finish.leaks ? plan.scenes.slice(1).map((p) => p.from) : [];
  return (
    <AbsoluteFill style={{ background: st.colors.bg }}>
      {plan.scenes.map((p, i) => {
        const next = plan.scenes[i + 1];
        const extra = next ? next.inFrames : 0;
        return (
          <Sequence key={p.id + i} from={p.from} durationInFrames={p.durationInFrames + extra} premountFor={plan.fps}>
            <Shot props={props} index={i} dur={p.durationInFrames} />
          </Sequence>
        );
      })}
      <Leaks frames={leaks} fps={plan.fps} color={st.colors.primary} color2={st.colors.secondary} strength={isLight(st.colors.bg) ? 0.45 : 0.8} />
      <Finish grain={film.finish.grain ?? st.grain} vignette={film.finish.vignette} light={isLight(st.colors.bg)} />
      {props.audioSrc ? <Audio src={props.audioSrc} /> : null}
    </AbsoluteFill>
  );
};
