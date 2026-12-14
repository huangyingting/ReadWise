import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { updateArticleMastery } from "@/lib/learning/article-mastery";
import { clampActiveTime } from "@/lib/engagement/reading-speed";

/**
 * Adds a session's active reading time (a delta, clamped server-side) to
 * `ArticleMastery.timeSpentMs`, so concurrent tabs and devices accumulate.
 */
export const POST = defineV1Route(endpoints.recordReadingTime, async ({ params, body, session }) => {
  await requireReadableArticle(params.id, session.user);
  const mastery = await updateArticleMastery(session.user.id, params.id, {
    timeSpentMs: clampActiveTime(body.activeMs),
    accumulateTime: true,
  });
  return { timeSpentMs: mastery?.timeSpentMs ?? null };
});
