import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getAdaptiveLevelRecommendation } from "@/lib/leveling";
import { enforceRateLimitPolicy, sessionUserRateLimitPolicy } from "@/lib/security/rate-limit/index";

const LEVEL_RECOMMENDATION_RATE_LIMIT = sessionUserRateLimitPolicy("lookup");

/**
 * Evidence-based CEFR suggestion (RW-040) from recent quiz scores, difficulty
 * votes, and skill confidence. Read-only: applying it is an explicit profile
 * update, which records the change in level history.
 */
export const GET = defineV1Route(endpoints.getLevelRecommendation, async ({ session }) => {
  await enforceRateLimitPolicy(LEVEL_RECOMMENDATION_RATE_LIMIT, { session });
  const recommendation = await getAdaptiveLevelRecommendation(session.user.id);
  if (!recommendation) throw new ApiError(404, "Profile not found");
  return {
    suggestion: recommendation.suggestion,
    confidence: recommendation.confidence,
    rationale: recommendation.explanation.join(" "),
    explanation: recommendation.explanation,
    targetLevel: recommendation.targetLevel,
    recommendedLevel: recommendation.recommendedLevel,
    currentLevel: recommendation.currentLevel,
  };
});
