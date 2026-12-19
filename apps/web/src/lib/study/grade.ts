/**
 * Flashcard grading use case behind `/api/v1/study/flashcards/{id}/grade`.
 *
 * The SM-2 write is authoritative; the Today word-review step update is
 * best-effort. Analytics carry the grade only, never the word.
 */
import { gradeFlashcard, getReviewSummary } from "@/lib/learning/flashcards";
import { recordEvent, ANALYTICS_EVENT_TYPES } from "@/lib/analytics/events";
import { bestEffortMastery } from "@/lib/learning/primitives";
import { markTodayWordReviewComplete } from "@/lib/engagement/today-session/integrations";
import type { Grade } from "@/lib/learning/srs";

export type GradedFlashcard = { dueAt: Date | null; dueCount: number };

/** Grades a card; null when it does not exist or belongs to another user. */
export async function gradeFlashcardForLearner(
  userId: string,
  savedWordId: string,
  grade: Grade,
): Promise<GradedFlashcard | null> {
  const result = await gradeFlashcard(userId, savedWordId, grade);
  if (!result) return null;

  const { dueCount } = await getReviewSummary(userId);
  await recordEvent({ type: ANALYTICS_EVENT_TYPES.studyReview, userId, properties: { grade } });
  await bestEffortMastery("flashcard.today_word_review", () => markTodayWordReviewComplete({ userId }));
  return { dueAt: result.dueAt, dueCount };
}
