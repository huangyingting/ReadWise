import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { throwIfFailed } from "@/lib/utils/result";
import { reorderReadingSeriesItems } from "@/lib/engagement/series";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

export const POST = defineV1Route(endpoints.adminReorderSeries, async ({ req, params, body, session, requestId }) => {
  const result = await reorderReadingSeriesItems(params.id, body.articleIds);
  throwIfFailed(result);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminSeriesReorder,
    targetType: "series",
    targetId: params.id,
    metadata: { articleCount: result.series.articleCount },
  });
  return { ok: true as const, series: result.series };
});
