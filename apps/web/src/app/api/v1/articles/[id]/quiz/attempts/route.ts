import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { getArticleQuizHistory, recordQuizAttempt } from "@/lib/learning/quiz-mastery";
import { getOrCreateArticleQuiz } from "@/lib/learning/quiz";
import { gradeQuizAnswers, QuizGradingError, type GradedAnswer } from "@/lib/learning/quiz-grading";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { updateArticleMastery } from "@/lib/learning/article-mastery";
import { recordLearnerEvidence } from "@/lib/learning/learner-evidence";
import { recordReadingSkillEvidence } from "@/lib/learning/reading-skill-evidence";
import { bestEffortMastery } from "@/lib/learning/primitives";
import { recordEvent, ANALYTICS_EVENT_TYPES } from "@/lib/analytics/events";
import { markTodayComprehensionComplete } from "@/lib/engagement/today-session/integrations";
import { markAssignmentQuizComplete } from "@/lib/classroom";

function badAttemptRequest(err: unknown, fallback: string): ApiError {
  return new ApiError(400, err instanceof QuizGradingError ? err.message : fallback);
}

async function updateQuizMasterySignals(userId: string, articleId: string, scorePct: number, answers: GradedAnswer[]) {
  await Promise.all([
    bestEffortMastery("quiz.article_mastery", () => updateArticleMastery(userId, articleId)),
    recordLearnerEvidence(userId, { activity: "quiz-completed", scorePct }),
    bestEffortMastery("quiz.reading_skills", () => recordReadingSkillEvidence(userId, answers)),
  ]);
}

/**
 * Records a quiz attempt. The client submits only its selected answer indices;
 * grading happens here against the stored correct answers, so a forged score
 * cannot inflate mastery. `?level=` grades against that level's questions.
 */
export const POST = defineV1Route(endpoints.submitQuizAttempt, async ({ req, params, query, body, session }) => {
  const userId = session.user.id;
  const { article, context } = await requireReadableArticle(params.id, session.user);

  const quiz = await getOrCreateArticleQuiz(article.id, context, query.level);
  if (!quiz || quiz.fallback || quiz.questions.length === 0) {
    throw new ApiError(400, "Quiz is not available for this article");
  }

  let graded;
  try {
    graded = gradeQuizAnswers(quiz.questions, body.answers);
  } catch (err) {
    throw badAttemptRequest(err, "Invalid answers");
  }

  const clientMutationId = body.clientMutationId ?? req.headers.get("x-client-mutation-id") ?? null;
  let result;
  try {
    result = await recordQuizAttempt(userId, article.id, graded.correctCount, graded.total, {
      clientMutationId,
      answers: graded.answers,
      levelKey: query.level,
    });
  } catch (err) {
    throw badAttemptRequest(err, "Invalid attempt data");
  }

  if (result.created) {
    const { attempt } = result;
    await updateQuizMasterySignals(userId, article.id, attempt.scorePct, graded.answers);
    // Product analytics: metadata only, never quiz content.
    await recordEvent({
      type: ANALYTICS_EVENT_TYPES.quizComplete,
      userId,
      articleId: article.id,
      properties: { scorePct: attempt.scorePct, correctCount: attempt.correctCount, totalQuestions: attempt.totalQuestions },
    });
    await bestEffortMastery("quiz.today_comprehension", () =>
      markTodayComprehensionComplete({
        userId,
        articleId: article.id,
        requestTimezone: body.timezone ?? null,
        localDate: body.localDate ?? null,
      }),
    );
    await bestEffortMastery("quiz.assignment_completion", () =>
      markAssignmentQuizComplete({ userId, articleId: article.id, scorePct: attempt.scorePct, levelKey: query.level }),
    );
  }

  return { attempt: result.attempt, best: result.best };
});

/** The caller's attempts for the article, newest first (own attempts only). */
export const GET = defineV1Route(endpoints.getQuizHistory, async ({ params, session }) => {
  const { article } = await requireReadableArticle(params.id, session.user);
  return getArticleQuizHistory(session.user.id, article.id);
});
