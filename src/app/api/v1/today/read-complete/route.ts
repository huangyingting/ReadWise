import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { enforceTodayGate, markTodayReadingCompleteManual } from "@/lib/engagement/today-session/actions";

/**
 * Manual fallback that marks today's article read. It updates Today step state
 * only and never touches `ReadingProgress`, so it cannot fabricate reading facts.
 */
export const POST = defineV1Route(endpoints.completeTodayReading, async ({ body, session }) => {
  enforceTodayGate();
  const view = await markTodayReadingCompleteManual({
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
