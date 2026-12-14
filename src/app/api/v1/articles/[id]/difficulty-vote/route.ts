import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { updateArticleMastery } from "@/lib/learning/article-mastery";
import { bestEffortMastery } from "@/lib/learning/primitives";
import { submitDifficultyVote } from "@/lib/reader/commands";
import { markTodayComprehensionComplete } from "@/lib/engagement/today-session/integrations";

/**
 * Upserts the caller's difficulty vote and returns the vote distribution.
 * The vote feeds article mastery and completes Today's comprehension step for
 * today's article (both best-effort).
 */
export const PUT = defineV1Route(endpoints.voteArticleDifficulty, async ({ params, body, session }) => {
  const userId = session.user.id;
  await requireReadableArticle(params.id, session.user);
  const result = await submitDifficultyVote(userId, params.id, body.vote);
  await bestEffortMastery("difficulty.article_mastery", () => updateArticleMastery(userId, params.id));
  await bestEffortMastery("difficulty.today_comprehension", () =>
    markTodayComprehensionComplete({ userId, articleId: params.id }),
  );
  return result;
});
