import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { deleteCoachMemory } from "@/lib/learning/coach-memory";

/**
 * "Clear learning memory" (#810): deletes the coach's memory rows. Skill
 * mastery (the source of truth) is kept, so memory rebuilds from activity.
 */
export const DELETE = defineV1Route(endpoints.clearCoachMemory, async ({ session }) => {
  await deleteCoachMemory(session.user.id);
  return { ok: true as const };
});
