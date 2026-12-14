import { z } from "zod";
import { IsoDateTime } from "./common.ts";

export const FLASHCARD_GRADES = ["again", "hard", "good", "easy"] as const;
export const FlashcardGrade = z.enum(FLASHCARD_GRADES);
export type FlashcardGrade = z.infer<typeof FlashcardGrade>;

export const Flashcard = z.object({
  /** Saved-word id. */
  id: z.string(),
  word: z.string(),
  explanation: z.string().nullable(),
  example: z.string().nullable(),
  contextSentence: z.string().nullable(),
  articleId: z.string().nullable(),
});
export type Flashcard = z.infer<typeof Flashcard>;

export const FlashcardDeck = z.object({
  cards: z.array(Flashcard),
  /** Total cards due now (may exceed `cards.length`). */
  dueCount: z.number().int(),
});
export type FlashcardDeck = z.infer<typeof FlashcardDeck>;

export const GradeBody = z.object({ grade: FlashcardGrade });

export const GradeResult = z.object({
  dueAt: IsoDateTime.nullable(),
  dueCount: z.number().int(),
});
export type GradeResult = z.infer<typeof GradeResult>;
