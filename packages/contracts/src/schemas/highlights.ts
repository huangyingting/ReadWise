import { z } from "zod";
import { Cursor, IsoDateTime, page } from "./common.ts";

export const Highlight = z.object({
  id: z.string(),
  quote: z.string(),
  note: z.string().nullable(),
  /** Highlight colour key, or null for the default. */
  color: z.string().nullable(),
  createdAt: IsoDateTime,
  article: z.object({ id: z.string(), title: z.string() }),
});
export type Highlight = z.infer<typeof Highlight>;

export const HighlightPage = page(Highlight).extend({ total: z.number().int() });
export type HighlightPage = z.infer<typeof HighlightPage>;

export const HighlightsQuery = z.object({
  q: z.string().trim().max(200).optional(),
  cursor: Cursor.optional(),
});
