import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { recordTodayReflection } from "@/lib/learning/review-assets";
import { enforceTodayGate } from "@/lib/engagement/today-session/actions";

/**
 * Optional Today bonus (#812): one sentence after reading, stored as the note
 * of one of the learner's own highlights. It never alters Today completion and
 * never reaches the TodaySession row or analytics.
 */
export const POST = defineV1Route(endpoints.recordTodayReflection, async ({ body, session }) => {
  enforceTodayGate();
  const result = await recordTodayReflection({
    userId: session.user.id,
    highlightId: body.highlightId,
    sentence: body.sentence,
  });
  if (!result.ok) throw new ApiError(result.status, result.error);
  return { ok: true as const, highlightId: result.highlightId };
});
