import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { requireProfileInput } from "@/lib/api-v1/profile-input";
import { completeOnboarding } from "@/lib/profile/commands";
import { recordEvent, ANALYTICS_EVENT_TYPES } from "@/lib/analytics/events";
import { revalidateUserCache } from "@/lib/cache";

export const POST = defineV1Route(endpoints.completeOnboarding, async ({ body, session }) => {
  const userId = session.user.id;
  const profile = requireProfileInput(body);
  await completeOnboarding(userId, profile);
  // Funnel entry point; metadata only, never free-text answers.
  await recordEvent({
    type: ANALYTICS_EVENT_TYPES.onboardingComplete,
    userId,
    properties: { englishLevel: profile.englishLevel, topicCount: profile.topics.length },
  });
  revalidateUserCache(userId);
  return { ok: true as const };
});
