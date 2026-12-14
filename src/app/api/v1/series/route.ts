import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { listPublicSeriesForUser } from "@/lib/engagement/series";

/** Series metadata, counts, and the caller's enrollment only — never reading history. */
export const GET = defineV1Route(endpoints.listSeries, async ({ session }) => ({
  series: await listPublicSeriesForUser(session.user.id),
}));
