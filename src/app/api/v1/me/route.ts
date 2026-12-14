import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { toLevel, toUserSummary } from "@/lib/api-v1/mappers";
import { getProfile, isOnboarded } from "@/lib/profile/repository";
import { parseTopics } from "@/lib/profile/schema";

export const GET = defineV1Route(endpoints.getMe, async ({ session }) => {
  const profile = await getProfile(session.user.id);
  return {
    user: toUserSummary(session.user),
    profile: profile
      ? {
          level: toLevel(profile.englishLevel),
          dailyGoal: profile.dailyGoal,
          topics: parseTopics(profile.topics),
          timezone: profile.timezone,
          goalPath: profile.goalPath,
          onboarded: isOnboarded(profile),
        }
      : null,
  };
});
