import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { enforceTodayGate, skipTodaySession } from "@/lib/engagement/today-session/actions";

/**
 * Skips today's plan with a controlled reason. Idempotent and capped by a
 * daily limit: a further skip reports `limitReached` with a browse fallback.
 */
export const POST = defineV1Route(endpoints.skipToday, async ({ body, session }) => {
  enforceTodayGate();
  const result = await skipTodaySession({
    userId: session.user.id,
    skipReason: body.skipReason,
    requestTimezone: body.timezone ?? null,
    localDate: body.localDate ?? null,
  });
  return {
    skipped: result.skipped,
    limitReached: result.limitReached,
    browseFallback: result.browseFallback,
    status: result.session.status,
    completionTier: result.session.completionTier,
    promotedBackupIds: result.promotedBackupIds,
  };
});
