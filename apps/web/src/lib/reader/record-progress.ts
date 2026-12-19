/**
 * Records reading progress and its side effects for one article (behind
 * `PUT /api/v1/articles/{id}/progress`).
 *
 * The progress write is authoritative; mastery, Today, and assignment updates
 * are best-effort and never fail the write. Analytics carry metadata only.
 */
import { saveProgress } from "@/lib/engagement/progress";
import { updateArticleMastery } from "@/lib/learning/article-mastery";
import { recordLearnerEvidence } from "@/lib/learning/learner-evidence";
import { bestEffortMastery } from "@/lib/learning/primitives";
import { recordEvent, ANALYTICS_EVENT_TYPES } from "@/lib/analytics/events";
import { revalidateUserCache } from "@/lib/cache";
import { syncTodayReadingFromProgress } from "@/lib/engagement/today-session/integrations";
import { syncAssignmentReadingProgress } from "@/lib/classroom";
import { dateKey } from "@/lib/engagement/time";

export type RecordProgressInput = {
  userId: string;
  article: { id: string; category: string | null };
  percent: number;
  timezone?: string | null;
  /** Local date the reading happened (offline replays); activity is credited only for today. */
  localDate?: string | null;
};

export type RecordedProgress = { percent: number; completed: boolean };

export async function recordReadingProgress(input: RecordProgressInput): Promise<RecordedProgress> {
  const { userId, article } = input;
  const currentLocalDate = dateKey(new Date(), input.timezone ?? "UTC");
  const progress = await saveProgress(userId, article.id, input.percent, {
    timezone: input.timezone,
    recordActivity: input.localDate == null || input.localDate === currentLocalDate,
  });

  await Promise.all([
    bestEffortMastery("progress.article_mastery", () => updateArticleMastery(userId, article.id)),
    recordLearnerEvidence(userId, { activity: "reading-progress", percent: progress.percent }),
  ]);
  if (progress.completedNow) {
    await recordEvent({
      type: ANALYTICS_EVENT_TYPES.progressComplete,
      userId,
      articleId: article.id,
      properties: { percent: progress.percent, category: article.category },
    });
    // Completed articles are excluded from the personalised feed.
    revalidateUserCache(userId);
  }
  await bestEffortMastery("progress.today_reading", () =>
    syncTodayReadingFromProgress({
      userId,
      articleId: article.id,
      percent: progress.percent,
      completed: progress.completed,
      requestTimezone: input.timezone ?? null,
      localDate: input.localDate ?? null,
    }),
  );
  await bestEffortMastery("progress.assignment_completion", () =>
    syncAssignmentReadingProgress({
      userId,
      articleId: article.id,
      percent: progress.percent,
      completed: progress.completed,
    }),
  );
  return { percent: progress.percent, completed: progress.completed };
}
