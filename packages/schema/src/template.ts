import { z } from 'zod';
import { FilmBackground, FilmFormatId, FilmMood, FilmTransition, MotionStyle } from './film.ts';

/**
 * Plantilla de una marca: el diseño de su motion graphics (y de sus reels) guardado para que
 * los siguientes videos salgan igual. Vive dentro del kit de la marca.
 */
export const BrandTemplate = z.object({
  savedAt: z.string(),
  /** De qué película salió. */
  from: z.string().optional(),
  motion: z.object({
    style: z.string(),
    format: FilmFormatId.optional(),
    colors: MotionStyle.shape.colors.partial().optional(),
    fonts: MotionStyle.shape.fonts.partial().optional(),
    background: FilmBackground.optional(),
    transitions: z.array(FilmTransition).optional(),
    radius: z.number().optional(),
    mood: FilmMood.optional(),
    pace: z.number().optional(),
    leaks: z.boolean().optional(),
  }),
  /** Edición de reels: diseño de subtítulos y estilo de títulos. */
  edicion: z.object({ captions: z.string().optional(), textStyle: z.string().optional(), graficosPro: z.boolean().optional(), destellos: z.boolean().optional() }).default({}),
});
export type BrandTemplate = z.infer<typeof BrandTemplate>;
