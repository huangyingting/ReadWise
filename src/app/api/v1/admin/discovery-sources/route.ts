import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { listDiscoverySourceMetrics } from "@/lib/scraper/incremental/observability-query";

/** Discovery sources with their observability metric summaries. */
export const GET = defineV1Route(endpoints.adminListDiscoverySources, async ({ query }) => ({
  sources: await listDiscoverySourceMetrics(query),
}));
