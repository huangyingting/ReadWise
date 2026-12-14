import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { requireProfileInput } from "@/lib/api-v1/profile-input";
import { updateProfile } from "@/lib/profile/commands";
import { revalidateUserCache } from "@/lib/cache";

export const PUT = defineV1Route(endpoints.updateProfile, async ({ body, session }) => {
  // Profile upsert and level-history record run in one transaction.
  await updateProfile(session.user.id, requireProfileInput(body));
  // Topics and level drive feed scoring.
  revalidateUserCache(session.user.id);
  return { ok: true as const };
});
