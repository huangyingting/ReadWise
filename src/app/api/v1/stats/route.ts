import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getStreakSummary } from "@/lib/engagement/streak";
import { getReviewSummary } from "@/lib/learning/flashcards";

export const GET = defineV1Route(endpoints.getStats, async ({ session }) => {
  const [streak, { dueCount }] = await Promise.all([
    getStreakSummary(session.user.id),
    getReviewSummary(session.user.id),
  ]);
  return { ...streak, dueCount };
});
