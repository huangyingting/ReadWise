import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getDueFlashcards, getReviewSummary } from "@/lib/learning/flashcards";

export const GET = defineV1Route(endpoints.getFlashcards, async ({ session }) => {
  const [cards, { dueCount }] = await Promise.all([
    getDueFlashcards(session.user.id),
    getReviewSummary(session.user.id),
  ]);
  return { cards, dueCount };
});
