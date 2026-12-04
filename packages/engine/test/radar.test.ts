import { describe, expect, it } from 'vitest';
import { badge, filterDates, median, outlierScores, postFromEntry, sortPosts, toCsv, type RadarPost } from '../src/radar.ts';

const NOW = Date.UTC(2026, 11, 4) / 1000;
const day = 86_400;
const post = (i: number, vistas: number, extra: Partial<RadarPost> = {}): RadarPost => ({
  url: `https://www.tiktok.com/@x/video/${i}`, ts: NOW - (i + 4) * day, vistas, ...extra,
});

describe('radar de virales', () => {
  it('mediana', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeUndefined();
  });

  it('puntaje = vistas ÷ mediana del creador', () => {
    const posts = [post(0, 5000), ...[1, 2, 3, 4, 5, 6].map((i) => post(i, 1000))];
    const r = outlierScores(posts, NOW);
    expect(r.base).toBe(1000);
    expect(r.posts[0].puntaje).toBe(5);
    expect(r.posts[0].insignia).toBe('viral 5×');
    expect(r.posts[1].insignia).toBeUndefined();
  });

  it('las fijadas y las de menos de 3 días no cuentan para lo normal', () => {
    const posts = [
      { ...post(0, 900_000), fijado: true },
      { ...post(1, 800_000), ts: NOW - day },
      ...[2, 3, 4, 5, 6].map((i) => post(i, 2000)),
    ];
    const r = outlierScores(posts, NOW);
    expect(r.base).toBe(2000);
    expect(r.posts[1].puntaje).toBe(400);
  });

  it('con muy pocas publicaciones avisa y no pone puntaje', () => {
    const r = outlierScores([post(0, 10), post(1, 20)], NOW);
    expect(r.base).toBeUndefined();
    expect(r.aviso).toMatch(/pocas publicaciones/);
    expect(r.posts.every((p) => p.puntaje === undefined)).toBe(true);
  });

  it('insignias desde 2×', () => {
    expect(badge(1.9)).toBeUndefined();
    expect(badge(2)).toBe('viral 2×');
    expect(badge(4.1)).toBe('viral 4×');
  });

  it('ordena por cada criterio', () => {
    const a = post(1, 100, { likes: 9, puntaje: 1 });
    const b = post(2, 300, { likes: 1, puntaje: 3 });
    expect(sortPosts([a, b], 'vistas')[0]).toBe(b);
    expect(sortPosts([a, b], 'likes')[0]).toBe(a);
    expect(sortPosts([a, b], 'recientes')[0]).toBe(a);
    expect(sortPosts([a, b], 'antiguos')[0]).toBe(b);
  });

  it('lee las entradas de yt-dlp (TikTok y YouTube)', () => {
    const tt = postFromEntry({ url: 'https://www.tiktok.com/@x/video/1', title: 'hola', view_count: 10, like_count: 2, comment_count: 1, repost_count: 3, timestamp: NOW });
    expect(tt).toMatchObject({ vistas: 10, likes: 2, comentarios: 1, compartidos: 3, fecha: '2026-12-04' });
    const yt = postFromEntry({ url: 'https://www.youtube.com/shorts/abc', title: 'x', view_count: 5 });
    expect(yt?.fecha).toBeUndefined();
    expect(postFromEntry({ title: 'sin link' })).toBeNull();
  });

  it('filtra por fechas y deja las que no tienen fecha', () => {
    const ps = [{ ...post(1, 1), fecha: '2026-11-01' }, { ...post(2, 1), fecha: '2026-12-01' }, { url: 'u' }];
    expect(filterDates(ps, '2026-11-15').length).toBe(2);
  });

  it('CSV para Excel en español: BOM, «;» y comillas', () => {
    const csv = toCsv([{ url: 'https://x', vistas: 1200, puntaje: 2.5, titulo: 'Hola; "mundo"' }]);
    expect(csv.startsWith('﻿Link;Fecha;Vistas')).toBe(true);
    expect(csv).toContain('2,5');
    expect(csv).toContain('"Hola; ""mundo"""');
  });
});
