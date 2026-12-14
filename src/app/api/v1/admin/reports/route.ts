import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { listContentReports } from "@/lib/moderation/reports";

/** The content-report moderation queue, filtered by status and paginated. */
export const GET = defineV1Route(endpoints.adminListReports, async ({ query }) => listContentReports(query));
