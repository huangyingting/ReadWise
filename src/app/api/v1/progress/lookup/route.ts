import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getProgressSummaries } from "@/lib/engagement/progress";

/** Progress for many listing cards in one request (no N+1). */
export const POST = defineV1Route(endpoints.lookupProgress, async ({ body, session }) => ({
  progress: await getProgressSummaries(session.user.id, [...new Set(body.ids)]),
}));
