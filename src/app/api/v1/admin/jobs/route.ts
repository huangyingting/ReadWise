import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { listAdminJobs, getJobDashboard } from "@/lib/admin/jobs";

/** Filtered background jobs plus the queue dashboard. */
export const GET = defineV1Route(endpoints.adminListJobs, async ({ query }) => {
  const [result, dashboard] = await Promise.all([
    listAdminJobs({
      status: query.status ?? null,
      type: query.type ?? null,
      articleId: query.articleId ?? null,
      failureReason: query.reason ?? null,
      stuck: query.stuck,
      page: query.page,
    }),
    getJobDashboard(),
  ]);
  return { ...result, dashboard };
});
