import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getDueFlashcards } from "@/lib/learning/flashcards";
import { buildCloze } from "@/lib/learning/cloze";
import { enforceRateLimitPolicy, sessionUserRateLimitPolicy } from "@/lib/security/rate-limit/index";

const CLOZE_RATE_LIMIT = sessionUserRateLimitPolicy("lookup");

/**
 * Due cards as cloze items. Cards without a usable example sentence come back
 * with `cloze: null` so the client falls back to definition mode.
 */
export const GET = defineV1Route(endpoints.getClozeCards, async ({ query, session }) => {
  await enforceRateLimitPolicy(CLOZE_RATE_LIMIT, { session });
  const cards = await getDueFlashcards(session.user.id, query.limit);
  return {
    items: cards.map((card) => {
      const result = card.example ? buildCloze(card.word, card.example) : null;
      return {
        id: card.id,
        word: card.word,
        explanation: card.explanation,
        example: card.example,
        contextSentence: card.contextSentence,
        articleId: card.articleId,
        cloze: result?.ok ? { masked: result.card.masked, answerLength: result.card.answerLength } : null,
      };
    }),
  };
});
