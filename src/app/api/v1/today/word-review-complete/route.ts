import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { enforceTodayGate, markTodayWordReviewComplete } from "@/lib/engagement/today-session/actions";

/**
 * Marks today's word-review step complete (#811), e.g. when the offline queue
 * replays it. Completion is monotonic, so duplicate replays are no-ops.
 */
export const POST = defineV1Route(endpoints.completeTodayWordReview, async ({ body, session }) => {
  enforceTodayGate();
  const view = await markTodayWordReviewComplete({
    userId: session.user.id,
    requestTimezone: body.timezone ?? null,
    localDate: body.localDate ?? null,
  });
  if (!view) return { updated: false as const };
  return {
    updated: true as const,
    status: view.status,
    completionTier: view.completionTier,
    completed: view.completedAt != null,
  };
});
