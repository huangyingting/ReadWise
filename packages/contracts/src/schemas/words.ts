import { z } from "zod";
import { Cursor, IsoDateTime, page } from "./common.ts";

export const SavedWord = z.object({
  id: z.string(),
  word: z.string(),
  explanation: z.string().nullable(),
  example: z.string().nullable(),
  contextSentence: z.string().nullable(),
  articleId: z.string().nullable(),
  createdAt: IsoDateTime,
  /** Next flashcard review time; null for words never reviewed. */
  dueAt: IsoDateTime.nullable(),
});
export type SavedWord = z.infer<typeof SavedWord>;

export const SavedWordPage = page(SavedWord).extend({ total: z.number().int() });
export type SavedWordPage = z.infer<typeof SavedWordPage>;

export const WordsQuery = z.object({
  q: z.string().trim().max(100).optional(),
  filter: z.enum(["all", "due", "new"]).optional(),
  cursor: Cursor.optional(),
});

const Word = z.string().trim().min(1).max(200);

export const SaveWordBody = z.object({
  word: Word,
  explanation: z.string().max(5000).nullish(),
  example: z.string().max(5000).nullish(),
  contextSentence: z.string().max(2000).nullish(),
  articleId: z.string().min(1).max(200).nullish(),
});

/** Words travel in request bodies, never URLs, so they stay out of access logs. */
export const WordBody = z.object({ word: Word });

export const DictionaryEntry = z.object({
  word: z.string(),
  found: z.boolean(),
  /** Base form that matched, when different from `word`. */
  lookedUp: z.string().nullable(),
  phonetic: z.string().nullable(),
  audioUrl: z.string().nullable(),
  meanings: z.array(
    z.object({
      partOfSpeech: z.string(),
      definitions: z.array(z.object({ definition: z.string(), example: z.string().nullable() })),
    }),
  ),
  frequencyTier: z.enum(["top1k", "top5k", "academic"]).nullable(),
});
export type DictionaryEntry = z.infer<typeof DictionaryEntry>;
