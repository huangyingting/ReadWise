import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getDiscoverySourceMetrics } from "@/lib/scraper/incremental/observability-query";

/** One source's status, drift signals, candidate rollups, delay percentiles, and volume anomaly. */
export const GET = defineV1Route(endpoints.adminGetDiscoverySource, async ({ params }) => {
  const source = await getDiscoverySourceMetrics(params.id);
  if (!source) throw new ApiError(404, "Discovery source not found");
  return { source };
});
