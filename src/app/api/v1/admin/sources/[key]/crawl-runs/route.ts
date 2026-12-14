import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getContentSource, listRecentCrawlRuns } from "@/lib/scraper/sources";

/** Recent crawl-run summaries for drift triage: counts and outcomes only. */
export const GET = defineV1Route(endpoints.adminListCrawlRuns, async ({ params, query }) => {
  if (!(await getContentSource(params.key))) throw new ApiError(404, "Content source not found");
  return { ok: true as const, providerKey: params.key, runs: await listRecentCrawlRuns(params.key, query.limit) };
});
