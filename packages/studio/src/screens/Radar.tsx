import React, { useEffect, useState } from 'react';
import type { Ctx } from '../App.tsx';
import { api } from '../useProject.ts';
import { Icon } from '../Icon.tsx';
import { IgSesion } from '../IgSesion.tsx';

/**
 * Radar de virales: pega el link de un perfil y mira cuáles de sus videos superaron lo normal
 * de ese creador. Exporta a Excel / Google Sheets, transcribe y guarda ideas en el disco. Solo lee.
 */
interface Post { url: string; titulo?: string; fecha?: string; vistas?: number; likes?: number; comentarios?: number; compartidos?: number; duracion?: number; puntaje?: number; insignia?: string }
interface Result { perfil: string; plataforma: string; seguidores?: number; leidos: number; base?: number; orden: string; aviso?: string; posts: Post[]; csv: string }
interface Idea { id: string; source: { url: string; platform: string; author?: string; views?: number; caption?: string }; transcripcion?: string; nota?: string; guardada: string }

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const ORDERS: [string, string][] = [['puntaje', 'Puntaje viral'], ['vistas', 'Vistas'], ['likes', 'Likes'], ['comentarios', 'Comentarios'], ['compartidos', 'Compartidos'], ['recientes', 'Más recientes'], ['antiguos', 'Más antiguos']];
const n = (v?: number) => (v === undefined ? '—' : v >= 1e6 ? `${(v / 1e6).toFixed(1)} M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)} mil` : String(v));
const isIg = (u: string) => /instagram\.com/i.test(u);

export const Radar: React.FC<{ ctx: Ctx }> = ({ ctx }) => {
  const [url, setUrl] = useState('');
  const [orden, setOrden] = useState('puntaje');
  const [max, setMax] = useState(40);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [busy, setBusy] = useState('');
  const [r, setR] = useState<Result | null>(null);
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [texto, setTexto] = useState<Record<string, string>>({});
  const loadIdeas = () => api<Idea[]>('/api/ideas').then(setIdeas).catch(() => {});
  useEffect(() => { loadIdeas(); }, []);

  const buscar = async (o = orden) => {
    if (!url.trim()) return ctx.toast('Pega el link de un perfil.');
    setBusy('Leyendo el perfil…');
    try { setR(await api<Result>('/api/radar', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ url: url.trim(), orden: o, max, desde, hasta }) })); }
    catch (e: any) { ctx.toast(e.message); } finally { setBusy(''); }
  };
  const transcribir = async (u: string) => {
    setBusy('Bajando y transcribiendo el video…');
    try {
      const t = await api<{ texto?: string }>('/api/radar/transcribir', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ url: u }) });
      setTexto((x) => ({ ...x, [u]: t.texto ?? 'No se detectó voz en el video.' }));
    } catch (e: any) { ctx.toast(e.message); } finally { setBusy(''); }
  };
  const guardar = async (u: string) => {
    setBusy('Guardando la idea en el disco…');
    try { await api('/api/ideas', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ url: u }) }); ctx.toast('Idea guardada: queda aunque el creador la borre.'); loadIdeas(); }
    catch (e: any) { ctx.toast(e.message); } finally { setBusy(''); }
  };

  return (
    <div className="scroll"><div className="page col" style={{ gap: 18, maxWidth: 1100, margin: '0 auto' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0 }}>Radar de virales</h1>
        <a className="btn rect" href="#/proyectos"><Icon name="back" />Proyectos</a>
      </div>
      <p className="muted" style={{ margin: 0 }}>Pega el link de un perfil y mira qué videos superaron lo normal de ese creador. «Viral 3×» = triplicó sus vistas de siempre. Solo lee: no publica ni interactúa.</p>

      <section className="card col" style={{ gap: 12 }} aria-label="Buscar en un perfil">
        <label className="field">Link del perfil
          <input value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && buscar()} placeholder="https://www.tiktok.com/@cuenta · https://www.youtube.com/@canal/shorts · https://www.instagram.com/cuenta" />
        </label>
        {isIg(url) && <IgSesion toast={ctx.toast} profileHint={url.trim()} />}
        <div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label className="field">Ordenar por
            <select value={orden} onChange={(e) => { setOrden(e.target.value); if (r) buscar(e.target.value); }}>
              {ORDERS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label className="field">Videos a leer
            <input type="number" min={5} max={300} value={max} onChange={(e) => setMax(Number(e.target.value))} style={{ width: 90 }} />
          </label>
          <label className="field">Desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
          <label className="field">Hasta<input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
          <button className="btn primary" disabled={!!busy} onClick={() => buscar()}><Icon name="search" />{busy || 'Buscar'}</button>
        </div>
      </section>

      {r && (
        <section className="card col" style={{ gap: 10 }} aria-label="Resultados">
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <strong>{r.perfil} · {r.plataforma} · {r.leidos} videos{r.seguidores ? ` · ${n(r.seguidores)} seguidores` : ''}{r.base ? ` · lo normal: ${n(r.base)} vistas` : ''}</strong>
            <a className="btn rect small" href={`/api/radar/archivo?f=${encodeURIComponent(r.csv)}`}><Icon name="export" />Excel / Sheets</a>
          </div>
          {r.aviso && <p className="muted small" style={{ margin: 0 }}><Icon name="warning" /> {r.aviso}</p>}
          <table className="small" style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr style={{ textAlign: 'left' }}><th>#</th><th>Video</th><th>Vistas</th><th>Likes</th><th>Coment.</th><th>Puntaje</th><th>Fecha</th><th /></tr></thead>
            <tbody>
              {r.posts.map((p, i) => (
                <React.Fragment key={p.url}>
                  <tr style={{ borderTop: '1px solid var(--line, #8883)' }}>
                    <td>{i + 1}</td>
                    <td style={{ maxWidth: 380 }}><a href={p.url} target="_blank" rel="noreferrer">{p.titulo?.slice(0, 90) || p.url}</a></td>
                    <td>{n(p.vistas)}</td><td>{n(p.likes)}</td><td>{n(p.comentarios)}</td>
                    <td>{p.insignia ? <span className="pill">{p.insignia}</span> : p.puntaje !== undefined ? `${p.puntaje}×` : '—'}</td>
                    <td>{p.fecha ?? '—'}</td>
                    <td className="row" style={{ gap: 4 }}>
                      <button className="btn ghost small" disabled={!!busy} onClick={() => transcribir(p.url)} title="Leer lo que se dice en el video"><Icon name="captions" />Transcribir</button>
                      <button className="btn ghost small" disabled={!!busy} onClick={() => guardar(p.url)} title="Guardar en el disco con su transcripción"><Icon name="bookmark" />Guardar</button>
                    </td>
                  </tr>
                  {texto[p.url] && <tr><td /><td colSpan={7} className="muted">{texto[p.url]}</td></tr>}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="card col" style={{ gap: 8 }} aria-label="Ideas guardadas">
        <strong><Icon name="bookmark" /> Ideas guardadas ({ideas.length})</strong>
        {!ideas.length && <p className="muted small" style={{ margin: 0 }}>Todavía no hay. Pulsa «Guardar» en un video del radar.</p>}
        {ideas.map((i) => (
          <details key={i.id} className="col">
            <summary>{i.source.author ?? i.source.platform} · {n(i.source.views)} vistas · {i.guardada.slice(0, 10)}{i.nota ? ` · ${i.nota}` : ''}</summary>
            <div className="col" style={{ gap: 6, padding: '6px 0 6px 16px' }}>
              <a href={i.source.url} target="_blank" rel="noreferrer" className="small">{i.source.url}</a>
              <video src={`/api/ideas/video/${encodeURIComponent(i.id)}`} controls preload="none" style={{ maxWidth: 220, borderRadius: 8 }} />
              {i.transcripcion && <p className="small" style={{ margin: 0 }}>{i.transcripcion}</p>}
            </div>
          </details>
        ))}
      </section>
    </div></div>
  );
};
