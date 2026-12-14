import { endpoints } from "@readwise/contracts";
import { defineV1FileRoute } from "@/lib/api-v1/define-route";
import { exportMetricsPrometheus } from "@/lib/metrics";
import { refreshJobQueueDepthMetrics } from "@/lib/jobs/metrics";

/** Process metrics in Prometheus text exposition format. */
export const GET = defineV1FileRoute(endpoints.adminGetMetrics, async () => {
  await refreshJobQueueDepthMetrics();
  return new Response(exportMetricsPrometheus(), {
    status: 200,
    headers: { "content-type": "text/plain; version=0.0.4; charset=utf-8", "cache-control": "no-store" },
  });
});
