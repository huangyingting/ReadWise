/**
 * Learner vocabulary use cases behind the `/api/v1` word and dictionary routes.
 *
 * Saving or looking up a word is a word exposure (best-effort mastery). Product
 * analytics carry metadata only — never the word, explanation, or definition.
 */
import { saveWord } from "@/lib/lexical/saved-words";
import { lookupWord } from "@/lib/lexical/lookup";
import type { DictionaryResult } from "@/lib/lexical/provider";
import { recordWordExposure } from "@/lib/learning/word-mastery";
import { bestEffortMastery } from "@/lib/learning/primitives";
import { recordEvent, ANALYTICS_EVENT_TYPES } from "@/lib/analytics/events";
import { frequencyTier } from "@/lib/lexical/frequency";

export type SaveWordInput = {
  word: string;
  explanation?: string | null;
  example?: string | null;
  contextSentence?: string | null;
  articleId?: string | null;
};

/** Saves (or updates) a word in the learner's study list. */
export async function saveWordForLearner(userId: string, input: SaveWordInput): Promise<void> {
  await saveWord(userId, {
    word: input.word,
    explanation: input.explanation ?? null,
    example: input.example ?? null,
    contextSentence: input.contextSentence ?? null,
    articleId: input.articleId ?? null,
  });
  await bestEffortMastery("vocabulary.save.exposure", () =>
    recordWordExposure(userId, input.word, { articleId: input.articleId ?? undefined }),
  );
  await recordEvent({
    type: ANALYTICS_EVENT_TYPES.saveWord,
    userId,
    articleId: input.articleId ?? null,
    properties: { hasArticle: Boolean(input.articleId) },
  });
}

/** Dictionary lookup for a learner, with the word's frequency tier. */
export async function lookupWordForLearner(userId: string, word: string): Promise<DictionaryResult> {
  const result = await lookupWord(word);
  await bestEffortMastery("dictionary.exposure", () => recordWordExposure(userId, word));
  await recordEvent({ type: ANALYTICS_EVENT_TYPES.lookup, userId, properties: { found: result.found } });
  return { ...result, frequencyTier: frequencyTier(word) };
}
