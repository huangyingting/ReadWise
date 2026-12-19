import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { getPronunciationHistory, recordPronunciationAttempt } from "@/lib/speech/pronunciation";
import { enforceRateLimitPolicy, sessionUserRateLimitPolicy } from "@/lib/security/rate-limit/index";
import { articleAccessContextForUser, getReadableArticleById } from "@/lib/article-library";
import { recordLearnerEvidence } from "@/lib/learning/learner-evidence";

/**
 * Pronunciation is scored on the device (audio is never uploaded), so the
 * server cannot re-score: the contract clamps each score to 0–100, unknown
 * fields are dropped, and the endpoint is rate-limited.
 */
const PRONUNCIATION_RATE_LIMIT = sessionUserRateLimitPolicy("ai");

export const POST = defineV1Route(endpoints.recordPronunciationAttempt, async ({ body, session }) => {
  if (body.articleId) {
    const article = await getReadableArticleById(body.articleId, await articleAccessContextForUser(session.user));
    if (!article) throw new ApiError(404, "Article not found");
  }
  await enforceRateLimitPolicy(PRONUNCIATION_RATE_LIMIT, { session });
  const attempt = { ...body, articleId: body.articleId ?? undefined };
  const result = await recordPronunciationAttempt(session.user.id, attempt);
  // Best-effort: pronunciation feeds the pronunciation skill; accuracy is a
  // weaker listening signal.
  await recordLearnerEvidence(session.user.id, {
    activity: "pronunciation-attempt",
    pronunciationScore: body.pronScore,
    accuracyScore: body.accuracyScore,
  });
  return result;
});

export const GET = defineV1Route(endpoints.getPronunciationHistory, async ({ query, session }) =>
  getPronunciationHistory(session.user.id, { limit: query.limit }),
);
