import React, { useEffect, useMemo, useState } from 'react';
import { Player } from '@remotion/player';
import { FILM_FORMATS, SCENE_INFO, type Film, type FilmProps, type FilmScene } from '@axioma/schema';
import { Film as FilmComp } from '@axioma/remotion/src/film/Film.tsx';
import type { Ctx } from '../App.tsx';
import { api, uploadFile, waitJob, type Job } from '../useProject.ts';
import { Icon } from '../Icon.tsx';

/**
 * Motion graphics: videos 100 % animados a partir de una idea, sin material grabado.
 * Lista → crear (idea, formato, estilo, duración, marca) → ver, «¿Cambiamos algo?», deshacer y exportar.
 */
interface Summary { id: string; title: string; scenes: number; style: string; format: string; client?: string; updatedAt: string; lastRender?: string; score?: number }
interface StyleInfo { id: string; name: string; colors: { bg: string; primary: string; secondary: string; text: string }; own: boolean }
interface Brand { id: string; name: string; colors: { primary: string; secondary: string }; template: boolean }
interface Catalog { films: Summary[]; styles: StyleInfo[]; brands: Brand[]; voices: string[]; ia: { local: boolean; claude: boolean } }
interface View { film: Film; props: FilmProps; history: { at: string; label: string }[]; last: { url: string | null; at: string; quality?: string; stale: boolean } | null; label?: string }
interface Score { total: number; pass: boolean; categories: { name: string; score: number; notes: string[] }[] }

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const QUICK: [string, string][] = [['rapido', 'Más rápido'], ['calmado', 'Más calmado'], ['look', 'Otro look'], ['musica', 'Otra música']];
const KIND_NAME: Record<string, string> = { portada: 'Portada', cinetica: 'Texto palabra a palabra', titular: 'Titular', cita: 'Cita', puntos: 'Puntos', cuadricula: 'Cuadrícula', pasos: 'Pasos', comparacion: 'Antes / ahora', cifra: 'Cifra', dona: 'Porcentaje', barras: 'Barras', linea: 'Línea', producto: 'Producto', precio: 'Precio', cta: 'Llamada a la acción', logo: 'Logo', tresd: 'Texto 3D', dispositivo: 'Celular o portátil', clip: 'Tu video', galeria: 'Galería 3D', libre: 'Libre (código)' };

export const Motion: React.FC<{ ctx: Ctx }> = ({ ctx }) => {
  const fid = ctx.sceneId;
  const [cat, setCat] = useState<Catalog | null>(null);
  const load = () => api<Catalog>('/api/motion').then(setCat).catch((e) => ctx.toast(e.message));
  useEffect(() => { load(); }, [fid]);
  if (fid) return <FilmView ctx={ctx} id={fid} cat={cat} onBack={() => ctx.go('motion', { s: null })} />;
  return <FilmList ctx={ctx} cat={cat} />;
};

const FilmList: React.FC<{ ctx: Ctx; cat: Catalog | null }> = ({ ctx, cat }) => {
  const [idea, setIdea] = useState('');
  const [formato, setFormato] = useState('9:16');
  const [estilo, setEstilo] = useState('editorial');
  const [duracion, setDuracion] = useState(25);
  const [marca, setMarca] = useState('');
  const [voz, setVoz] = useState(false);
  const [ia, setIa] = useState('auto');
  const [busy, setBusy] = useState('');
  const create = async () => {
    if (!idea.trim()) return ctx.toast('Escribe la idea del video.');
    setBusy('Escribiendo el guion…');
    try {
      const job = await api<Job>('/api/motion/crear', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ idea, formato, estilo, duracion, marca: marca || undefined, voz, ia }) });
      const done = await waitJob(job, (j) => setBusy(j.message || 'Creando…'));
      if (done.result?.note) ctx.toast(String(done.result.note));
      ctx.go('motion', { s: String(done.result?.id) });
    } catch (e: any) { ctx.toast(e.message); } finally { setBusy(''); }
  };
  return (
    <div className="scroll"><div className="page col" style={{ gap: 18, maxWidth: 980, margin: '0 auto' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0 }}>Motion graphics</h1>
        <a className="btn rect" href="#/proyectos"><Icon name="back" />Proyectos</a>
      </div>
      <p className="muted" style={{ margin: 0 }}>Videos 100 % animados a partir de una idea, sin grabar nada. La música y los efectos se crean solos.</p>
      <section className="card col" style={{ gap: 12 }} aria-label="Crear un motion graphics">
        <label className="field">¿De qué trata el video?
          <textarea rows={2} value={idea} placeholder="Ej.: Promo de una cafetería con domicilios" onChange={(e) => setIdea(e.target.value)} />
        </label>
        <div className="motion-grid">
          <label className="field">Formato
            <select value={formato} onChange={(e) => setFormato(e.target.value)}>{Object.entries(FILM_FORMATS).map(([k, f]) => <option key={k} value={k}>{k} · {f.name}</option>)}</select>
          </label>
          <label className="field">Estilo
            <select value={estilo} onChange={(e) => setEstilo(e.target.value)}>{(cat?.styles ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}{s.own ? ' (propio)' : ''}</option>)}</select>
          </label>
          <label className="field">Duración: {duracion} s
            <input type="range" min={8} max={90} step={1} value={duracion} onChange={(e) => setDuracion(Number(e.target.value))} />
          </label>
          <label className="field">Marca
            <select value={marca} onChange={(e) => setMarca(e.target.value)}><option value="">Sin marca</option>{(cat?.brands ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}{b.template ? ' · con plantilla' : ''}</option>)}</select>
          </label>
          <label className="field">Quién escribe el guion
            <select value={ia} onChange={(e) => setIa(e.target.value)}>
              <option value="auto">Automático</option>
              <option value="local" disabled={!cat?.ia.local}>IA local{cat && !cat.ia.local ? ' (no disponible)' : ''}</option>
              <option value="claude" disabled={!cat?.ia.claude}>Claude</option>
              <option value="plantilla">Plantilla (sin IA)</option>
            </select>
          </label>
          <label className="row" style={{ alignSelf: 'end', minHeight: 40 }}><input type="checkbox" checked={voz} disabled={!cat?.voices.length} onChange={(e) => setVoz(e.target.checked)} /> Voz en off</label>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          {busy ? <span className="muted" role="status">{busy}</span> : null}
          <button className="btn primary" disabled={Boolean(busy)} onClick={create}><Icon name="sparkle" />Crear motion graphics</button>
        </div>
      </section>
      <section className="col" aria-label="Motion graphics creados">
        <h2 style={{ margin: 0, fontSize: 16 }}>Creados</h2>
        {!cat ? <span className="muted">Cargando…</span> : !cat.films.length ? <span className="muted">Todavía no hay ninguno.</span> : (
          <div className="motion-list">
            {cat.films.map((f) => (
              <a key={f.id} className="card motion-item" href={`#/motion?s=${encodeURIComponent(f.id)}`}>
                <strong>{f.title}</strong>
                <span className="small muted">{f.scenes} escenas · {cat.styles.find((s) => s.id === f.style)?.name ?? f.style} · {f.format}{f.client ? ` · ${f.client}` : ''}</span>
                <span className="small muted">{f.lastRender ? 'Exportado' : 'Sin exportar'}{f.score != null ? ` · nota ${f.score}` : ''}</span>
              </a>
            ))}
          </div>
        )}
      </section>
    </div></div>
  );
};

const FilmView: React.FC<{ ctx: Ctx; id: string; cat: Catalog | null; onBack: () => void }> = ({ ctx, id, cat, onBack }) => {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState('');
  const [pedido, setPedido] = useState('');
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState(0);
  const [video, setVideo] = useState<string | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [score, setScore] = useState<Score | null>(null);
  const [sel, setSel] = useState(0);
  const [draft, setDraft] = useState<Film | null>(null);

  const apply = (x: View, msg?: string) => { setV(x); setDraft(null); if (msg) ctx.toast(msg); };
  useEffect(() => { api<View>(`/api/motion/leer?id=${encodeURIComponent(id)}`).then((x) => { apply(x); setVideo(x.last?.url ?? null); }).catch((e) => setErr(e.message)); }, [id]);

  const call = async (url: string, body: unknown, what: string) => {
    setBusy(what);
    try {
      const x = await api<View>(url, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
      apply(x, x.label);
      setScore(null);
    } catch (e: any) { ctx.toast(e.message); } finally { setBusy(''); }
  };
  const q = `?id=${encodeURIComponent(id)}`;
  const change = (body: unknown) => call(`/api/motion/cambiar${q}`, body, 'Aplicando el cambio…');
  const undo = () => call(`/api/motion/deshacer${q}`, {}, 'Deshaciendo…');
  const save = async () => {
    if (!draft) return;
    setBusy('Guardando…');
    try { apply(await api<View>(`/api/motion/guardar${q}&label=${encodeURIComponent('Textos')}`, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(draft) }), 'Guardado.'); } catch (e: any) { ctx.toast(e.message); } finally { setBusy(''); }
  };
  const render = async (calidad: string) => {
    setBusy('Exportando…'); setProgress(0);
    try {
      const job = await api<Job>(`/api/motion/render${q}`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ calidad }) });
      const done = await waitJob(job, (j) => { setProgress(j.progress); setBusy(j.message || 'Exportando…'); });
      setVideo(`${done.result?.file}?t=${Date.now()}`);
      const x = await api<View>(`/api/motion/leer${q}`); apply(x, 'Video listo.');
    } catch (e: any) { ctx.toast(e.message); } finally { setBusy(''); setProgress(0); }
  };
  const preview = async () => {
    setBusy('Dibujando un cuadro por escena…');
    try { const done = await waitJob(await api<Job>(`/api/motion/vista${q}`, { method: 'POST' }), (j) => setBusy(j.message)); setSheet(String(done.result?.sheet)); } catch (e: any) { ctx.toast(e.message); } finally { setBusy(''); }
  };
  const evaluate = async () => {
    setBusy('Revisando la calidad…');
    try { setScore(await api<Score>(`/api/motion/evaluar${q}`, { method: 'POST' })); } catch (e: any) { ctx.toast(e.message); } finally { setBusy(''); }
  };
  const upload = async (file: File, tipo: string) => {
    setBusy('Subiendo…');
    try { apply(await uploadFile<View>(`/api/motion/imagen${q}&escena=${tipo === 'logo' ? '' : sel}&tipo=${tipo}&filename=${encodeURIComponent(file.name)}`, file, (f) => setBusy(`Subiendo… ${Math.round(f * 100)} %`)), 'Archivo agregado.'); } catch (e: any) { ctx.toast(e.message); } finally { setBusy(''); }
  };
  const saveStyle = async () => {
    const nombre = prompt('Nombre del estilo propio:');
    if (!nombre?.trim()) return;
    try { await api(`/api/motion/estilos${q}`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ nombre }) }); ctx.toast('Estilo guardado.'); } catch (e: any) { ctx.toast(e.message); }
  };
  const brandTemplate = async (aplicar: boolean, marca?: string) => {
    try {
      const r = await api<any>('/api/marcas/plantilla', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ id, marca, aplicar }) });
      if (aplicar) apply(r, 'Plantilla aplicada.'); else ctx.toast('Plantilla de la marca guardada: los siguientes videos salen con este diseño.');
    } catch (e: any) { ctx.toast(e.message); }
  };

  const film = draft ?? v?.film;
  const props = useMemo(() => (v && film ? { ...v.props, film: { ...v.props.film, scenes: v.props.film.scenes.map((s, i) => ({ ...s, ...pickText(film.scenes[i]) })) } } : null), [v, film]);
  if (err) return <div className="page col" style={{ alignItems: 'center' }}><strong>No se pudo abrir</strong><span className="muted">{err}</span><button className="btn rect" onClick={onBack}>Volver</button></div>;
  if (!v || !film || !props) return <div className="page muted" role="status">Cargando…</div>;
  const sc = film.scenes[Math.min(sel, film.scenes.length - 1)];
  const editScene = (patch: Partial<FilmScene>) => setDraft({ ...film, scenes: film.scenes.map((s, i) => (i === sel ? { ...s, ...patch } : s)) });
  const wide = props.plan.width > props.plan.height;

  return (
    <div className="scroll"><div className="page motion-view">
      <div className="row" style={{ justifyContent: 'space-between', gridColumn: '1 / -1' }}>
        <div className="row"><button className="btn rect" onClick={onBack}><Icon name="back" />Motion graphics</button><h1 style={{ margin: 0, fontSize: 20 }}>{film.title}</h1></div>
        {busy ? <span className="muted" role="status">{busy}{progress ? ` ${Math.round(progress * 100)} %` : ''}</span> : null}
      </div>

      <div className="col" style={{ gap: 10 }}>
        <div className="motion-player" style={{ aspectRatio: `${props.plan.width} / ${props.plan.height}`, maxWidth: wide ? '100%' : 420 }}>
          <Player component={FilmComp as any} inputProps={props} durationInFrames={props.plan.durationInFrames} fps={props.plan.fps} compositionWidth={props.plan.width} compositionHeight={props.plan.height} style={{ width: '100%', height: '100%' }} controls loop acknowledgeRemotionLicense />
        </div>
        <span className="small muted">Vista en vivo sin sonido · {(props.plan.durationInFrames / props.plan.fps).toFixed(1)} s · {film.scenes.length} escenas. La música y los efectos se crean al exportar.</span>
        <div className="row">
          <button className="btn rect" disabled={Boolean(busy)} onClick={preview}><Icon name="frame" />Hoja de fotogramas</button>
          <button className="btn rect" disabled={Boolean(busy)} onClick={evaluate}><Icon name="approve" />Nota de calidad</button>
        </div>
        {sheet ? <img src={sheet} alt="Un cuadro por escena" style={{ width: '100%', borderRadius: 10 }} /> : null}
        {score ? (
          <div className="card col" role="status" style={{ gap: 4 }}>
            <strong>Nota {score.total}/10 · {score.pass ? 'se puede entregar' : 'todavía no se entrega (mínimo 8)'}</strong>
            {score.categories.map((c) => <span key={c.name} className="small"><b>{c.name} {c.score}</b> · <span className="muted">{c.notes.join(' ')}</span></span>)}
          </div>
        ) : null}
        <div className="card col" style={{ gap: 8 }}>
          <strong>Exportar</strong>
          <div className="row">
            {[['borrador', 'Borrador'], ['alta', 'Alta'], ['maxima', 'Máxima'], ['4k', '4K']].map(([k, l]) => <button key={k} className={`btn rect${k === 'alta' ? ' primary' : ''}`} disabled={Boolean(busy)} onClick={() => render(k)}>{l}</button>)}
          </div>
          {video ? (
            <>
              {v.last?.stale ? <span className="small muted">Este video es de antes del último cambio.</span> : null}
              <video src={video} controls style={{ width: '100%', maxWidth: wide ? '100%' : 360, borderRadius: 10 }} />
              <a className="btn rect" href={video.split('?')[0]} download><Icon name="export" />Descargar MP4</a>
            </>
          ) : <span className="small muted">Aún no se exporta.</span>}
        </div>
      </div>

      <div className="col" style={{ gap: 12 }}>
        <section className="card col" style={{ gap: 8 }} aria-label="Cambiamos algo">
          <strong>¿Cambiamos algo?</strong>
          <div className="row">{QUICK.map(([k, l]) => <button key={k} className="btn rect" disabled={Boolean(busy)} onClick={() => change({ rapido: k })}>{l}</button>)}</div>
          <form className="row" style={{ flexWrap: 'nowrap' }} onSubmit={(e) => { e.preventDefault(); if (pedido.trim()) { change({ pedido }); setPedido(''); } }}>
            <input className="input" style={{ flex: 1, minWidth: 0 }} value={pedido} placeholder="Ej.: estilo lujo, formato 1:1, quita la escena 3" onChange={(e) => setPedido(e.target.value)} aria-label="Qué quieres cambiar" />
            <button className="btn primary" disabled={Boolean(busy) || !pedido.trim()}>Cambiar</button>
          </form>
          <div className="row">
            <button className="btn rect" disabled={Boolean(busy) || !v.history.length} onClick={undo} title={v.history[0] ? `Deshacer: ${v.history[0].label}` : 'No hay cambios'}><Icon name="undo" />Deshacer{v.history[0] ? `: ${v.history[0].label}` : ''}</button>
          </div>
        </section>

        <section className="card col" style={{ gap: 8 }} aria-label="Escenas">
          <strong>Escenas</strong>
          <div className="motion-scenes">
            {film.scenes.map((s, i) => (
              <button key={s.id} className={`btn rect small${i === sel ? ' primary' : ''}`} onClick={() => setSel(i)} title={SCENE_INFO[s.kind]}>{i + 1}. {KIND_NAME[s.kind]}</button>
            ))}
          </div>
          {sc ? (
            <div className="col" style={{ gap: 8 }}>
              <span className="small muted">{SCENE_INFO[sc.kind]}{sc.example ? ' · Lleva datos de EJEMPLO: confírmalos.' : ''}</span>
              {'title' in fieldsOf(sc.kind) ? <label className="field">Título<input value={sc.title ?? ''} onChange={(e) => editScene({ title: e.target.value })} /></label> : null}
              {'text' in fieldsOf(sc.kind) ? <label className="field">Texto (*palabra* se destaca)<textarea rows={2} value={sc.text ?? ''} onChange={(e) => editScene({ text: e.target.value })} /></label> : null}
              {'subtitle' in fieldsOf(sc.kind) ? <label className="field">Subtítulo<input value={sc.subtitle ?? ''} onChange={(e) => editScene({ subtitle: e.target.value })} /></label> : null}
              {'items' in fieldsOf(sc.kind) ? <label className="field">{sc.kind === 'comparacion' ? 'Antes (uno por línea)' : 'Elementos (uno por línea)'}<textarea rows={3} value={(sc.items ?? []).join('\n')} onChange={(e) => editScene({ items: e.target.value.split('\n').slice(0, 8) })} /></label> : null}
              {sc.kind === 'comparacion' ? <label className="field">Ahora (uno por línea)<textarea rows={3} value={(sc.items2 ?? []).join('\n')} onChange={(e) => editScene({ items2: e.target.value.split('\n').slice(0, 8) })} /></label> : null}
              {'cta' in fieldsOf(sc.kind) ? <label className="field">Texto del botón<input value={sc.cta ?? ''} onChange={(e) => editScene({ cta: e.target.value })} /></label> : null}
              {'price' in fieldsOf(sc.kind) ? <label className="field">Precio<input value={sc.price ?? ''} onChange={(e) => editScene({ price: e.target.value })} /></label> : null}
              {'value' in fieldsOf(sc.kind) ? <label className="field">Número<input type="number" value={sc.value ?? 0} onChange={(e) => editScene({ value: Number(e.target.value) })} /></label> : null}
              {film.voice.enabled ? <label className="field">Voz en off de esta escena<textarea rows={2} value={sc.voice ?? ''} onChange={(e) => editScene({ voice: e.target.value })} /></label> : null}
              {['producto', 'dispositivo', 'clip', 'galeria', 'logo'].includes(sc.kind) ? (
                <label className="btn rect" style={{ cursor: 'pointer' }}><Icon name="upload" />{sc.kind === 'clip' ? 'Subir video' : 'Subir foto o captura'}
                  <input type="file" hidden accept={sc.kind === 'clip' ? 'video/*' : 'image/*,video/*'} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f, sc.kind === 'galeria' ? 'images' : f.type.startsWith('video') ? 'video' : 'image'); e.target.value = ''; }} />
                </label>
              ) : null}
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                {draft ? <button className="btn rect" onClick={() => setDraft(null)}>Descartar</button> : null}
                <button className="btn primary" disabled={!draft || Boolean(busy)} onClick={save}><Icon name="save" />Guardar textos</button>
              </div>
            </div>
          ) : null}
        </section>

        <section className="card col" style={{ gap: 8 }} aria-label="Marca y estilo">
          <strong>Marca y estilo</strong>
          <span className="small muted">Estilo: {cat?.styles.find((s) => s.id === film.style)?.name ?? film.style}{film.client ? ` · Marca: ${film.client}` : ''}</span>
          <div className="row">
            <label className="btn rect" style={{ cursor: 'pointer' }}><Icon name="upload" />Logo
              <input type="file" hidden accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f, 'logo'); e.target.value = ''; }} />
            </label>
            <button className="btn rect" onClick={saveStyle}><Icon name="palette" />Guardar como estilo propio</button>
            {film.client ? <button className="btn rect" onClick={() => brandTemplate(false)}><Icon name="template" />Guardar como plantilla de {film.client}</button> : null}
          </div>
          {cat?.brands.length ? (
            <label className="field">Aplicar la plantilla de una marca
              <select value="" onChange={(e) => e.target.value && brandTemplate(true, e.target.value)}><option value="">Elegir marca…</option>{cat.brands.map((b) => <option key={b.id} value={b.id}>{b.name}{b.template ? ' · con plantilla' : ''}</option>)}</select>
            </label>
          ) : null}
        </section>
      </div>
    </div></div>
  );
};

/** Campos de texto que usa cada tipo de escena. */
function fieldsOf(kind: string): Record<string, true> {
  const t = (...k: string[]) => Object.fromEntries(k.map((x) => [x, true])) as Record<string, true>;
  const map: Record<string, Record<string, true>> = {
    portada: t('title', 'subtitle'), cinetica: t('text'), titular: t('title', 'subtitle'), cita: t('text', 'subtitle'),
    puntos: t('title', 'items'), cuadricula: t('title', 'items'), pasos: t('title', 'items'), comparacion: t('title', 'items'),
    cifra: t('title', 'value', 'subtitle'), dona: t('title', 'value'), barras: t('title'), linea: t('title'),
    producto: t('title', 'price'), precio: t('title', 'price', 'subtitle'), cta: t('title', 'cta', 'subtitle'), logo: t('title', 'subtitle'),
    tresd: t('title', 'subtitle'), dispositivo: t('title'), clip: t('title'), galeria: t('title'), libre: t('title', 'text'),
  };
  return map[kind] ?? t('title');
}
/** Textos editados (para verlos en vivo antes de guardar). */
const pickText = (s?: FilmScene) => (s ? { title: s.title, subtitle: s.subtitle, text: s.text, items: s.items, items2: s.items2, cta: s.cta, price: s.price, value: s.value } : {});
