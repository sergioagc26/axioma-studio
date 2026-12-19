import React from 'react';
import { AbsoluteFill, interpolate } from 'remotion';
import type { FilmSceneKind } from '@axioma/schema';
import { Device, Media } from './media.tsx';
import { FreeScene } from './Free.tsx';
import { alpha, clamp, easeInOut, easeOut, fit, isLight, marked, pop, ramp, upper, type SceneProps } from './kit.ts';

/** Zona útil: deja libres los bordes donde las redes ponen botones y textos. */
const Stage: React.FC<SceneProps & { children: React.ReactNode; align?: 'center' | 'start'; gap?: number }> = ({ W, H, wide, u, children, align = 'center', gap = 40 }) => (
  <AbsoluteFill style={{ padding: wide ? `${H * 0.1}px ${W * 0.08}px` : `${H * 0.13}px ${W * 0.09}px ${H * 0.17}px`, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: align === 'center' ? 'center' : 'flex-start', textAlign: align === 'center' ? 'center' : 'left', gap: gap * u }}>
    {children}
  </AbsoluteFill>
);

/**
 * Título que sube palabra por palabra detrás de una máscara. La máscara solo corta por abajo (por
 * donde entra la palabra): arriba y a los lados deja aire, o las tildes y la virgulilla de la Ñ
 * salen recortadas. Por eso la palabra arranca más abajo que su propio alto: sus acentos sobresalen.
 */
const Rise: React.FC<{ text: string; f: number; fps: number; size: number; font: string; color: string; hi: string; delay?: number; weight?: number; lh?: number; justify?: 'center' | 'flex-start' }> = ({ text, f, fps, size, font, color, hi, delay = 0, weight = 800, lh = 1.02, justify = 'center' }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: justify, columnGap: size * 0.25, rowGap: size * 0.04, fontFamily: font, fontSize: size, fontWeight: weight, lineHeight: lh, color, letterSpacing: '-0.01em' }}>
    {marked(text).map((w, i) => {
      const a = pop(f, fps, delay + i * 3, 16, 22);
      return (
        <span key={i} style={{ display: 'inline-block', paddingBottom: size * 0.06, clipPath: 'inset(-0.4em -0.15em 0 -0.15em)' }}>
          <span style={{ display: 'inline-block', transform: `translateY(${(1 - a) * 140}%) rotate(${(1 - a) * 6}deg)`, color: w.hi ? hi : color }}>{w.w}</span>
        </span>
      );
    })}
  </div>
);

const Sub: React.FC<SceneProps & { text?: string; delay?: number; size?: number }> = ({ text, delay = 10, size = 54, f, fps, st, u, body }) =>
  text ? <div style={{ fontFamily: body, fontSize: fit(text, size, 36, 34) * u, color: st.colors.muted, fontWeight: 500, lineHeight: 1.3, opacity: ramp(f, delay, delay + 14), transform: `translateY(${(1 - ramp(f, delay, delay + 18)) * 30 * u}px)`, maxWidth: '92%' }}>{text}</div> : null;

const Kicker: React.FC<SceneProps & { text?: string }> = ({ text, f, st, u, body }) =>
  text ? (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16 * u, fontFamily: body, fontSize: 36 * u, letterSpacing: '0.18em', textTransform: 'uppercase', color: st.colors.primary, fontWeight: 700, opacity: ramp(f, 0, 12) }}>
      <span style={{ width: 70 * u * ramp(f, 0, 18), height: 4 * u, background: st.colors.primary, borderRadius: 4 * u }} />{text}
    </div>
  ) : null;

const card = (p: SceneProps, extra: React.CSSProperties = {}): React.CSSProperties => {
  const light = isLight(p.st.colors.bg);
  return { background: light ? alpha('#FFFFFF', 0.75) : alpha(p.st.colors.text, 0.07), border: `${2 * p.u}px solid ${alpha(p.st.colors.text, light ? 0.08 : 0.12)}`, borderRadius: p.st.radius * p.u, boxShadow: `0 ${18 * p.u}px ${50 * p.u}px ${alpha('#000000', light ? 0.08 : 0.3)}`, backdropFilter: 'blur(6px)', ...extra };
};

// ---------- Texto ----------

const Portada: React.FC<SceneProps> = (p) => {
  const t = upper(p.st, p.s.title) || ' ';
  return (
    <Stage {...p} gap={36}>
      <Kicker {...p} text={p.film.brand.name} />
      <Rise text={t} f={p.f} fps={p.fps} size={fit(t, p.wide ? 170 : 168, 92, 12) * p.u} font={p.heading} color={p.st.colors.text} hi={p.st.colors.primary} delay={4} />
      <div style={{ width: 160 * p.u * ramp(p.f, 12, 30), height: 10 * p.u, borderRadius: 10 * p.u, background: `linear-gradient(90deg, ${p.st.colors.primary}, ${p.st.colors.secondary})` }} />
      <Sub {...p} text={p.s.subtitle} delay={16} />
    </Stage>
  );
};

const Cinetica: React.FC<SceneProps> = (p) => {
  const words = marked(p.s.text || p.s.title || ' ');
  const step = Math.max(3, Math.min(9, Math.floor((p.dur * 0.55) / Math.max(1, words.length))));
  const size = fit(p.s.text || p.s.title, 150, 82, 18) * p.u;
  return (
    <Stage {...p}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: `${size * 0.12}px ${size * 0.26}px`, fontFamily: p.heading, fontSize: size, fontWeight: 800, lineHeight: 1.05 }}>
        {words.map((w, i) => {
          const a = pop(p.f, p.fps, i * step, 11, 16);
          const now = p.f >= i * step && p.f < (i + 1) * step + 4;
          return (
            <span key={i} style={{ display: 'inline-block', opacity: a, transform: `scale(${0.4 + a * 0.6 + (now ? 0.06 : 0)}) translateY(${(1 - a) * 40 * p.u}px)`, color: w.hi ? (isLight(p.st.colors.primary) ? '#111' : '#fff') : p.st.colors.text, background: w.hi ? p.st.colors.primary : 'transparent', padding: w.hi ? `0 ${size * 0.14}px` : 0, borderRadius: p.st.radius * p.u * 0.6 }}>{upper(p.st, w.w)}</span>
          );
        })}
      </div>
    </Stage>
  );
};

const Titular: React.FC<SceneProps> = (p) => {
  const t = upper(p.st, p.s.title) || ' ';
  const size = fit(t, 140, 80, 14) * p.u;
  const draw = ramp(p.f, 14, 34, easeInOut);
  return (
    <Stage {...p} align="start" gap={30}>
      <Rise text={t} f={p.f} fps={p.fps} size={size} font={p.heading} color={p.st.colors.text} hi={p.st.colors.primary} justify="flex-start" />
      <svg width={620 * p.u} height={40 * p.u} viewBox="0 0 620 40" style={{ marginTop: -10 * p.u }}>
        <path d="M4 26 C 140 6, 300 6, 616 22" stroke={p.st.colors.primary} strokeWidth={10} fill="none" strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - draw} />
      </svg>
      <Sub {...p} text={p.s.subtitle} delay={20} />
    </Stage>
  );
};

const Cita: React.FC<SceneProps> = (p) => {
  const t = p.s.text || p.s.title || ' ';
  const a = pop(p.f, p.fps, 0);
  return (
    <Stage {...p} gap={26}>
      <div style={{ fontFamily: p.heading, fontSize: 260 * p.u, lineHeight: 0.6, color: p.st.colors.primary, transform: `scale(${a}) rotate(${(1 - a) * -20}deg)`, height: 140 * p.u }}>“</div>
      <div style={{ fontFamily: p.heading, fontStyle: 'italic', fontSize: fit(t, 96, 54, 34) * p.u, lineHeight: 1.18, color: p.st.colors.text, opacity: ramp(p.f, 6, 22), transform: `translateY(${(1 - ramp(p.f, 6, 26)) * 40 * p.u}px)` }}>{t}</div>
      {p.s.subtitle ? <div style={{ fontFamily: p.body, fontSize: 36 * p.u, color: p.st.colors.muted, fontWeight: 600, opacity: ramp(p.f, 20, 34) }}>— {p.s.subtitle}</div> : null}
    </Stage>
  );
};

// ---------- Listas ----------

const Title: React.FC<SceneProps & { size?: number; align?: 'center' | 'start' }> = (p) =>
  p.s.title ? <Rise text={upper(p.st, p.s.title)} f={p.f} fps={p.fps} size={fit(p.s.title, p.size ?? 104, 62, 16) * p.u} font={p.heading} color={p.st.colors.text} hi={p.st.colors.primary} justify={p.align === 'start' ? 'flex-start' : 'center'} /> : null;

const Puntos: React.FC<SceneProps> = (p) => {
  const items = p.s.items?.length ? p.s.items : ['…'];
  const gap = Math.max(5, Math.min(12, Math.floor((p.dur * 0.5) / items.length)));
  return (
    <Stage {...p} align="start" gap={44}>
      <Title {...p} align="start" />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 26 * p.u, width: '100%' }}>
        {items.map((it, i) => {
          const a = pop(p.f, p.fps, 10 + i * gap);
          return (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 26 * p.u, opacity: a, transform: `translateX(${(1 - a) * -80 * p.u}px)` }}>
              <div style={{ flex: 'none', width: 84 * p.u, height: 84 * p.u, borderRadius: Math.min(42, p.st.radius) * p.u, background: p.st.colors.primary, color: isLight(p.st.colors.primary) ? '#111' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: p.heading, fontSize: 44 * p.u, fontWeight: 800, transform: `scale(${a})` }}>✓</div>
              <div style={{ fontFamily: p.body, fontSize: fit(it, 66, 44, 22) * p.u, fontWeight: 600, color: p.st.colors.text, lineHeight: 1.2 }}>{it}</div>
            </div>
          );
        })}
      </div>
    </Stage>
  );
};

const Cuadricula: React.FC<SceneProps> = (p) => {
  const items = p.s.items?.length ? p.s.items.slice(0, 6) : ['…'];
  const cols = p.wide ? Math.min(3, items.length) : items.length > 3 ? 2 : 1;
  return (
    <Stage {...p} gap={44}>
      <Title {...p} />
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 24 * p.u, width: '100%' }}>
        {items.map((it, i) => {
          const a = pop(p.f, p.fps, 8 + i * 5, 13);
          return (
            <div key={i} style={card(p, { padding: `${36 * p.u}px ${30 * p.u}px`, transform: `scale(${0.6 + a * 0.4}) translateY(${(1 - a) * 60 * p.u}px)`, opacity: a, textAlign: 'left' })}>
              <div style={{ fontFamily: p.heading, fontSize: 40 * p.u, color: [p.st.colors.primary, p.st.colors.secondary][i % 2], fontWeight: 800, marginBottom: 10 * p.u }}>{String(i + 1).padStart(2, '0')}</div>
              <div style={{ fontFamily: p.body, fontSize: fit(it, 52, 34, 20) * p.u, fontWeight: 600, color: p.st.colors.text, lineHeight: 1.2 }}>{it}</div>
            </div>
          );
        })}
      </div>
    </Stage>
  );
};

const Pasos: React.FC<SceneProps> = (p) => {
  const items = p.s.items?.length ? p.s.items.slice(0, 5) : ['…'];
  const gap = Math.max(6, Math.min(14, Math.floor((p.dur * 0.55) / items.length)));
  const fill = ramp(p.f, 10, 10 + gap * items.length, easeInOut);
  const dot = 104 * p.u;
  return (
    <Stage {...p} align="start" gap={50}>
      <Title {...p} align="start" />
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 40 * p.u, width: '100%' }}>
        <div style={{ position: 'absolute', left: dot / 2 - 3 * p.u, top: dot / 2, bottom: dot / 2, width: 6 * p.u, background: alpha(p.st.colors.text, 0.12), borderRadius: 6 * p.u }}>
          <div style={{ width: '100%', height: `${fill * 100}%`, background: `linear-gradient(180deg, ${p.st.colors.primary}, ${p.st.colors.secondary})`, borderRadius: 6 * p.u }} />
        </div>
        {items.map((it, i) => {
          const a = pop(p.f, p.fps, 10 + i * gap);
          return (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 30 * p.u, position: 'relative' }}>
              <div style={{ flex: 'none', width: dot, height: dot, borderRadius: '50%', background: a > 0.5 ? p.st.colors.primary : p.st.colors.bg2, border: `${4 * p.u}px solid ${p.st.colors.primary}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: p.heading, fontSize: 50 * p.u, fontWeight: 800, color: a > 0.5 ? (isLight(p.st.colors.primary) ? '#111' : '#fff') : p.st.colors.primary, transform: `scale(${0.5 + a * 0.5})` }}>{i + 1}</div>
              <div style={{ fontFamily: p.body, fontSize: fit(it, 64, 42, 20) * p.u, fontWeight: 650, color: p.st.colors.text, opacity: a, transform: `translateX(${(1 - a) * 40 * p.u}px)` }}>{it}</div>
            </div>
          );
        })}
      </div>
    </Stage>
  );
};

const Comparacion: React.FC<SceneProps> = (p) => {
  const before = p.s.items?.length ? p.s.items : ['…'];
  const after = p.s.items2?.length ? p.s.items2 : ['…'];
  const col = (title: string, rows: string[], good: boolean, start: number) => {
    const a = pop(p.f, p.fps, start);
    const c = good ? p.st.colors.primary : p.st.colors.muted;
    return (
      <div style={card(p, { flex: 1, padding: 34 * p.u, opacity: a, transform: `translateY(${(1 - a) * 80 * p.u}px)`, textAlign: 'left', borderColor: good ? c : undefined, boxShadow: good ? `0 0 ${50 * p.u}px ${alpha(c, 0.35)}` : undefined })}>
        <div style={{ fontFamily: p.heading, fontSize: 54 * p.u, fontWeight: 800, color: c, marginBottom: 20 * p.u, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{title}</div>
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', gap: 16 * p.u, alignItems: 'baseline', fontFamily: p.body, fontSize: fit(r, 48, 32, 22) * p.u, color: good ? p.st.colors.text : p.st.colors.muted, marginTop: 14 * p.u, opacity: ramp(p.f, start + 6 + i * 4, start + 14 + i * 4), textDecoration: good ? 'none' : 'line-through', textDecorationColor: alpha(p.st.colors.muted, 0.6) }}>
            <span style={{ color: c, fontWeight: 800 }}>{good ? '✓' : '✕'}</span>{r}
          </div>
        ))}
      </div>
    );
  };
  return (
    <Stage {...p} gap={40}>
      <Title {...p} />
      <div style={{ display: 'flex', flexDirection: p.wide ? 'row' : 'column', gap: 28 * p.u, width: '100%' }}>
        {col('Antes', before, false, 8)}
        {col('Ahora', after, true, 20)}
      </div>
    </Stage>
  );
};

// ---------- Datos ----------

const num = (v: number, decimals: number) => v.toLocaleString('es-CO', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

const Cifra: React.FC<SceneProps> = (p) => {
  const v = p.s.value ?? 0;
  const dec = Number.isInteger(v) ? 0 : 1;
  const k = ramp(p.f, 4, Math.min(p.dur * 0.6, p.fps * 1.6), easeOut);
  const text = `${p.s.prefix ?? ''}${num(v * k, dec)}${p.s.suffix ?? ''}`;
  const a = pop(p.f, p.fps, 0, 10);
  return (
    <Stage {...p} gap={24}>
      <div style={{ position: 'relative', fontFamily: p.heading, fontSize: fit(text, 230, 120, 6) * p.u, fontWeight: 900, lineHeight: 1, color: p.st.colors.primary, transform: `scale(${0.7 + a * 0.3})`, textShadow: `0 0 ${60 * p.u}px ${alpha(p.st.colors.primary, 0.45)}`, fontVariantNumeric: 'tabular-nums' }}>{text}</div>
      {p.s.title ? <div style={{ fontFamily: p.body, fontSize: fit(p.s.title, 68, 42, 24) * p.u, fontWeight: 600, color: p.st.colors.text, opacity: ramp(p.f, 10, 24), maxWidth: '90%' }}>{p.s.title}</div> : null}
      <Sub {...p} text={p.s.subtitle} delay={22} size={36} />
    </Stage>
  );
};

const Dona: React.FC<SceneProps> = (p) => {
  const v = Math.max(0, Math.min(100, p.s.value ?? 0));
  const k = ramp(p.f, 6, Math.min(p.dur * 0.65, p.fps * 1.8), easeOut);
  const R = 44;
  const C = 2 * Math.PI * R;
  const size = (p.wide ? 520 : 600) * p.u;
  return (
    <Stage {...p} gap={36}>
      <div style={{ position: 'relative', width: size, height: size, transform: `scale(${0.6 + pop(p.f, p.fps, 0) * 0.4})` }}>
        <svg viewBox="0 0 100 100" width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
          <circle cx={50} cy={50} r={R} fill="none" stroke={alpha(p.st.colors.text, 0.1)} strokeWidth={9} />
          <circle cx={50} cy={50} r={R} fill="none" stroke={p.st.colors.primary} strokeWidth={9} strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - (v / 100) * k)} />
        </svg>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: p.heading, fontSize: 150 * p.u, fontWeight: 900, color: p.st.colors.text }}>{Math.round(v * k)}%</div>
      </div>
      {p.s.title ? <div style={{ fontFamily: p.body, fontSize: fit(p.s.title, 66, 42, 26) * p.u, fontWeight: 600, color: p.st.colors.text, opacity: ramp(p.f, 12, 26) }}>{p.s.title}</div> : null}
    </Stage>
  );
};

const Barras: React.FC<SceneProps> = (p) => {
  const data = p.s.data?.length ? p.s.data.slice(0, 8) : [{ label: '…', value: 1 }];
  const max = Math.max(...data.map((d) => d.value), 1);
  const h = (p.wide ? 520 : 760) * p.u;
  return (
    <Stage {...p} gap={40}>
      <Title {...p} />
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 22 * p.u, height: h, width: '100%', borderBottom: `${3 * p.u}px solid ${alpha(p.st.colors.text, 0.2)}` }}>
        {data.map((d, i) => {
          const g = ramp(p.f, 8 + i * 4, 30 + i * 4, easeOut);
          const top = i === data.indexOf(data.reduce((a, b) => (b.value > a.value ? b : a)));
          return (
            <div key={i} style={{ flex: 1, position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
              <div style={{ fontFamily: p.heading, fontSize: 38 * p.u, fontWeight: 800, color: top ? p.st.colors.primary : p.st.colors.text, opacity: g, marginBottom: 10 * p.u }}>{num(d.value * g, Number.isInteger(d.value) ? 0 : 1)}</div>
              <div style={{ width: '100%', height: `${(d.value / max) * 82 * g}%`, borderRadius: `${Math.min(24, p.st.radius) * p.u}px ${Math.min(24, p.st.radius) * p.u}px 0 0`, background: top ? `linear-gradient(180deg, ${p.st.colors.primary}, ${alpha(p.st.colors.primary, 0.6)})` : alpha(p.st.colors.text, 0.22), boxShadow: top ? `0 0 ${40 * p.u}px ${alpha(p.st.colors.primary, 0.4)}` : undefined }} />
              <div style={{ position: 'absolute', bottom: -50 * p.u, fontFamily: p.body, fontSize: 28 * p.u, color: p.st.colors.muted, fontWeight: 600, whiteSpace: 'nowrap' }}>{d.label}</div>
            </div>
          );
        })}
      </div>
      <div style={{ height: 30 * p.u }} />
    </Stage>
  );
};

const Linea: React.FC<SceneProps> = (p) => {
  const data = p.s.data?.length ? p.s.data.slice(0, 10) : [{ label: '', value: 0 }, { label: '', value: 1 }];
  const vals = data.map((d) => d.value);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals, lo + 1);
  const Wd = 900;
  const Hd = p.wide ? 420 : 560;
  const pts = data.map((d, i) => [40 + (i / Math.max(1, data.length - 1)) * (Wd - 80), Hd - 40 - ((d.value - lo) / (hi - lo)) * (Hd - 100)] as const);
  const path = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const draw = ramp(p.f, 8, Math.min(p.dur * 0.7, p.fps * 2), easeInOut);
  return (
    <Stage {...p} gap={30}>
      <Title {...p} />
      <svg viewBox={`0 0 ${Wd} ${Hd}`} width={Wd * p.u * (p.wide ? 1.3 : 0.92)} height={Hd * p.u * (p.wide ? 1.3 : 0.92)}>
        <defs>
          <linearGradient id="lf" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={p.st.colors.primary} stopOpacity={0.35} /><stop offset="1" stopColor={p.st.colors.primary} stopOpacity={0} /></linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1={20} x2={Wd - 20} y1={Hd * g} y2={Hd * g} stroke={alpha(p.st.colors.text, 0.08)} strokeWidth={2} />)}
        <path d={`${path} L${pts[pts.length - 1][0]} ${Hd} L${pts[0][0]} ${Hd} Z`} fill="url(#lf)" opacity={draw} />
        <path d={path} fill="none" stroke={p.st.colors.primary} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - draw} />
        {pts.map(([x, y], i) => {
          const on = draw >= i / Math.max(1, pts.length - 1) - 0.001;
          return (
            <g key={i} opacity={on ? 1 : 0}>
              <circle cx={x} cy={y} r={11} fill={p.st.colors.bg} stroke={p.st.colors.primary} strokeWidth={5} />
              <text x={x} y={Hd - 6} textAnchor="middle" fontSize={26} fill={p.st.colors.muted} fontFamily={p.body}>{data[i].label}</text>
              {i === pts.length - 1 ? <text x={x} y={y - 26} textAnchor="end" fontSize={40} fontWeight={800} fill={p.st.colors.text} fontFamily={p.heading}>{num(data[i].value, Number.isInteger(data[i].value) ? 0 : 1)}</text> : null}
            </g>
          );
        })}
      </svg>
    </Stage>
  );
};

// ---------- Venta ----------

const Tag: React.FC<SceneProps & { text: string; start: number; big?: boolean }> = (p) => {
  const a = pop(p.f, p.fps, p.start, 9, 16);
  const fg = isLight(p.st.colors.primary) ? '#111' : '#fff';
  return <div style={{ display: 'inline-block', padding: `${(p.big ? 24 : 16) * p.u}px ${(p.big ? 50 : 34) * p.u}px`, borderRadius: Math.max(14, p.st.radius) * p.u, background: p.st.colors.primary, color: fg, fontFamily: p.heading, fontSize: (p.big ? 130 : 68) * p.u, fontWeight: 900, transform: `scale(${a}) rotate(${(1 - a) * 12 - 3}deg)`, boxShadow: `0 ${16 * p.u}px ${40 * p.u}px ${alpha(p.st.colors.primary, 0.45)}` }}>{p.text}</div>;
};

const Producto: React.FC<SceneProps> = (p) => {
  const a = pop(p.f, p.fps, 0, 15, 24);
  const fl = Math.sin(p.f / 14) * 16 * p.u;
  const ry = Math.sin(p.f / 30) * 14 + (1 - a) * 50;
  const size = (p.wide ? 560 : 720) * p.u;
  return (
    <Stage {...p} gap={30}>
      <div style={{ position: 'relative', width: size, height: size, perspective: 1400 * p.u }}>
        <div style={{ position: 'absolute', left: '15%', right: '15%', bottom: -30 * p.u, height: 60 * p.u, borderRadius: '50%', background: alpha('#000000', 0.35), filter: `blur(${24 * p.u}px)`, transform: `scaleX(${1 - fl / (200 * p.u)})` }} />
        <div style={{ width: '100%', height: '100%', transform: `translateY(${fl - (1 - a) * 200 * p.u}px) rotateY(${ry}deg) rotateX(${Math.cos(p.f / 26) * 6}deg) scale(${0.7 + a * 0.3})`, borderRadius: p.st.radius * p.u * 1.5, overflow: 'hidden', boxShadow: `0 ${40 * p.u}px ${90 * p.u}px ${alpha('#000000', 0.35)}` }}>
          <Media src={p.s.image ? p.media[p.s.image] : undefined} st={p.st} u={p.u} label="La foto de tu producto" />
        </div>
        {p.s.price ? <div style={{ position: 'absolute', right: -20 * p.u, top: 30 * p.u }}><Tag {...p} text={p.s.price} start={14} /></div> : null}
      </div>
      {p.s.title ? <Rise text={upper(p.st, p.s.title)} f={p.f} fps={p.fps} size={fit(p.s.title, 84, 50, 18) * p.u} font={p.heading} color={p.st.colors.text} hi={p.st.colors.primary} delay={8} /> : null}
    </Stage>
  );
};

const Precio: React.FC<SceneProps> = (p) => {
  const strike = ramp(p.f, 6, 18);
  return (
    <Stage {...p} gap={30}>
      <Title {...p} size={72} />
      {p.s.oldPrice ? (
        <div style={{ position: 'relative', fontFamily: p.heading, fontSize: 80 * p.u, color: p.st.colors.muted, opacity: ramp(p.f, 0, 8) }}>
          {p.s.oldPrice}
          <div style={{ position: 'absolute', left: -10 * p.u, top: '52%', height: 8 * p.u, width: `calc(${strike * 100}% + ${20 * p.u}px)`, background: p.st.colors.secondary, transform: 'rotate(-8deg)', borderRadius: 8 * p.u }} />
        </div>
      ) : null}
      <Tag {...p} text={p.s.price || '[precio]'} start={p.s.oldPrice ? 16 : 6} big />
      <Sub {...p} text={p.s.subtitle} delay={24} />
    </Stage>
  );
};

const Cta: React.FC<SceneProps> = (p) => {
  const a = pop(p.f, p.fps, 10, 10);
  const pulse = 1 + Math.max(0, Math.sin((p.f - 20) / 6)) * 0.04 * (p.f > 20 ? 1 : 0);
  const click = p.f > p.fps * 1.1 && p.f < p.fps * 1.3;
  const fg = isLight(p.st.colors.primary) ? '#111' : '#fff';
  return (
    <Stage {...p} gap={46}>
      <Rise text={upper(p.st, p.s.title) || ' '} f={p.f} fps={p.fps} size={fit(p.s.title, 140, 76, 14) * p.u} font={p.heading} color={p.st.colors.text} hi={p.st.colors.primary} />
      <div style={{ position: 'relative' }}>
        <div style={{ padding: `${40 * p.u}px ${90 * p.u}px`, borderRadius: Math.max(20, p.st.radius * 2) * p.u, background: `linear-gradient(135deg, ${p.st.colors.primary}, ${p.st.colors.secondary})`, color: fg, fontFamily: p.heading, fontSize: fit(p.s.cta, 74, 46, 14) * p.u, fontWeight: 800, whiteSpace: 'nowrap', transform: `scale(${a * pulse * (click ? 0.94 : 1)})`, boxShadow: `0 ${20 * p.u}px ${60 * p.u}px ${alpha(p.st.colors.primary, 0.5)}` }}>{upper(p.st, p.s.cta || 'Escríbenos')} →</div>
        <svg viewBox="0 0 40 40" width={90 * p.u} height={90 * p.u} style={{ position: 'absolute', right: -20 * p.u, bottom: -60 * p.u, opacity: ramp(p.f, 16, 22), transform: `translate(${interpolate(p.f, [16, p.fps * 1.1], [80, 0], clamp) * p.u}px, ${interpolate(p.f, [16, p.fps * 1.1], [80, 0], clamp) * p.u}px) scale(${click ? 0.85 : 1})` }}>
          <path d="M8 4 L8 30 L15 24 L20 36 L25 34 L20 22 L30 22 Z" fill="#fff" stroke="#111" strokeWidth={2} strokeLinejoin="round" />
        </svg>
      </div>
      <Sub {...p} text={p.s.subtitle} delay={20} />
    </Stage>
  );
};

const Logo: React.FC<SceneProps> = (p) => {
  const a = pop(p.f, p.fps, 4, 12, 22);
  const ring = ramp(p.f, 2, 26);
  const src = p.s.image ? p.media[p.s.image] : p.logoSrc;
  const name = p.s.title || p.film.brand.name || '';
  return (
    <Stage {...p} gap={36}>
      <div style={{ position: 'relative', width: 420 * p.u, height: 420 * p.u, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: `${6 * p.u}px solid ${p.st.colors.primary}`, transform: `scale(${0.5 + ring * 0.9})`, opacity: 1 - ring }} />
        {src ? <div style={{ width: '82%', height: '82%', transform: `scale(${a})` }}><Media src={src} st={p.st} u={p.u} fit="contain" /></div>
          : <div style={{ fontFamily: p.heading, fontSize: fit(name, 120, 60, 10) * p.u, fontWeight: 900, color: p.st.colors.text, transform: `scale(${a})` }}>{upper(p.st, name)}</div>}
      </div>
      {src && name ? <div style={{ fontFamily: p.heading, fontSize: 64 * p.u, color: p.st.colors.text, fontWeight: 800, opacity: ramp(p.f, 12, 24) }}>{upper(p.st, name)}</div> : null}
      <Sub {...p} text={p.s.subtitle} delay={18} />
    </Stage>
  );
};

// ---------- 3D y material propio ----------

const Tresd: React.FC<SceneProps> = (p) => {
  const t = upper(p.st, p.s.title) || ' ';
  const size = fit(t, 240, 110, 8) * p.u;
  const ry = interpolate(p.f, [0, p.dur], [-28, 22], clamp);
  const depth = 18;
  const a = pop(p.f, p.fps, 0, 14, 24);
  return (
    <Stage {...p} gap={40}>
      <div style={{ perspective: 1600 * p.u }}>
        <div style={{ position: 'relative', transform: `rotateY(${ry}deg) rotateX(${Math.sin(p.f / 20) * 8}deg) scale(${a})`, transformStyle: 'preserve-3d', fontFamily: p.heading, fontSize: size, fontWeight: 900, lineHeight: 1 }}>
          {Array.from({ length: depth }, (_, i) => (
            <div key={i} style={{ position: i ? 'absolute' : 'relative', inset: 0, transform: `translateZ(${-i * 2.4 * p.u}px)`, color: i ? alpha(p.st.colors.primary, 1 - i / (depth + 4)) : p.st.colors.text, filter: i ? `brightness(${1 - i * 0.03})` : undefined }}>{t}</div>
          ))}
        </div>
      </div>
      <Sub {...p} text={p.s.subtitle} delay={14} />
    </Stage>
  );
};

const Dispositivo: React.FC<SceneProps> = (p) => {
  const a = pop(p.f, p.fps, 0, 15, 26);
  const kind = p.s.device ?? (p.wide ? 'portatil' : 'celular');
  const src = p.s.video ? p.media[p.s.video] : p.s.image ? p.media[p.s.image] : undefined;
  return (
    <Stage {...p} gap={36}>
      {p.s.title ? <Rise text={upper(p.st, p.s.title)} f={p.f} fps={p.fps} size={fit(p.s.title, 76, 48, 22) * p.u} font={p.heading} color={p.st.colors.text} hi={p.st.colors.primary} /> : null}
      <div style={{ perspective: 2000 * p.u }}>
        <div style={{ transform: `translateY(${(1 - a) * 400 * p.u}px) rotateX(${(1 - a) * 30 + Math.sin(p.f / 30) * 3}deg) rotateY(${Math.sin(p.f / 40) * 8}deg)` }}>
          <Device kind={kind} u={p.u} scale={kind === 'celular' ? (p.s.title ? 0.82 : 0.95) : p.wide ? 1 : 0.95}>
            <Media src={src} video={Boolean(p.s.video)} st={p.st} u={p.u} label="Tu captura o video" />
          </Device>
        </div>
      </div>
    </Stage>
  );
};

const Clip: React.FC<SceneProps> = (p) => {
  const src = p.s.video ? p.media[p.s.video] : p.s.image ? p.media[p.s.image] : undefined;
  const a = pop(p.f, p.fps, 6);
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', inset: 0, transform: `scale(${1.08 - ramp(p.f, 0, p.dur) * 0.08})` }}><Media src={src} video={Boolean(p.s.video)} st={p.st} u={p.u} label="Tu video" /></div>
      <AbsoluteFill style={{ background: `linear-gradient(180deg, transparent 50%, ${alpha('#000000', 0.7)} 100%)` }} />
      {p.s.title ? (
        <div style={{ position: 'absolute', left: p.W * 0.08, right: p.W * 0.08, bottom: p.H * (p.wide ? 0.12 : 0.2), fontFamily: p.heading, fontSize: fit(p.s.title, 84, 50, 20) * p.u, fontWeight: 800, color: '#fff', lineHeight: 1.05, opacity: a, transform: `translateY(${(1 - a) * 50 * p.u}px)` }}>
          <span style={{ background: p.st.colors.primary, color: isLight(p.st.colors.primary) ? '#111' : '#fff', padding: `0 ${16 * p.u}px`, boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone', borderRadius: 8 * p.u }}>{upper(p.st, p.s.title)}</span>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

const Galeria: React.FC<SceneProps> = (p) => {
  const imgs = p.s.images?.length ? p.s.images : p.s.image ? [p.s.image] : ['', '', ''];
  const n = Math.max(3, imgs.length);
  const rot = interpolate(p.f, [0, p.dur], [0, -360 / n * Math.max(1, n - 2)], { ...clamp, easing: easeInOut });
  const w = (p.wide ? 420 : 480) * p.u;
  const radius = (w / 2) / Math.tan(Math.PI / n) + 60 * p.u;
  return (
    <Stage {...p} gap={50}>
      <Title {...p} />
      <div style={{ width: w, height: w * 1.25, perspective: 2200 * p.u }}>
        <div style={{ position: 'relative', width: '100%', height: '100%', transformStyle: 'preserve-3d', transform: `translateZ(${-radius}px) rotateY(${rot}deg) scale(${0.7 + pop(p.f, p.fps, 0) * 0.3})` }}>
          {Array.from({ length: n }, (_, i) => (
            <div key={i} style={{ position: 'absolute', inset: 0, transform: `rotateY(${(360 / n) * i}deg) translateZ(${radius}px)`, borderRadius: p.st.radius * p.u, overflow: 'hidden', boxShadow: `0 ${30 * p.u}px ${60 * p.u}px ${alpha('#000000', 0.35)}`, backfaceVisibility: 'hidden' }}>
              <Media src={imgs[i % imgs.length] ? p.media[imgs[i % imgs.length]] : undefined} st={p.st} u={p.u} label={`Foto ${i + 1}`} />
            </div>
          ))}
        </div>
      </div>
    </Stage>
  );
};

export const SCENES: Record<FilmSceneKind, React.FC<SceneProps>> = {
  portada: Portada, cinetica: Cinetica, titular: Titular, cita: Cita,
  puntos: Puntos, cuadricula: Cuadricula, pasos: Pasos, comparacion: Comparacion,
  cifra: Cifra, dona: Dona, barras: Barras, linea: Linea,
  producto: Producto, precio: Precio, cta: Cta, logo: Logo,
  tresd: Tresd, dispositivo: Dispositivo, clip: Clip, galeria: Galeria,
  libre: FreeScene,
};
