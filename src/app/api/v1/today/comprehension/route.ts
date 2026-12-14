import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { enforceTodayGate, submitTodayComprehension } from "@/lib/engagement/today-session/actions";
import { loadTodayComprehensionCheck } from "@/lib/engagement/today-session";

/**
 * Today comprehension self-check (#807). The check never includes the correct
 * answer; submissions are graded server-side and a wrong answer returns a
 * remediation link. Payloads carry ids, enums, and booleans only.
 */
export const GET = defineV1Route(endpoints.getTodayComprehension, async ({ query, session }) => {
  enforceTodayGate();
  return loadTodayComprehensionCheck({ userId: session.user.id, requestTimezone: query.timezone ?? null });
});

/** A self-rating alone advances the step; no full quiz is required. */
export const POST = defineV1Route(endpoints.submitTodayComprehension, async ({ body, session }) => {
  enforceTodayGate();
  const result = await submitTodayComprehension({
    userId: session.user.id,
    requestTimezone: body.timezone ?? null,
    localDate: body.localDate ?? null,
    selfRating: body.selfRating,
    questionId: body.questionId ?? null,
    selectedIndex: body.selectedIndex == null ? null : Math.min(50, Math.max(0, Math.round(body.selectedIndex))),
    skillTag: body.skillTag ?? null,
    remediationViewed: body.remediationViewed ?? false,
  });
  // Null: no active Today session, or a no-candidate day with no primary article.
  return result ?? { updated: false as const };
});
