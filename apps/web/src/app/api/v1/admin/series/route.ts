import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { throwIfFailed } from "@/lib/utils/result";
import { createReadingSeries, listSeriesForAdmin } from "@/lib/engagement/series";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

export const GET = defineV1Route(endpoints.adminListSeries, async () => ({ series: await listSeriesForAdmin() }));

export const POST = defineV1Route(endpoints.adminCreateSeries, async ({ req, body, session, requestId }) => {
  const result = await createReadingSeries(body);
  throwIfFailed(result);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminSeriesCreate,
    targetType: "series",
    targetId: result.series.id,
    metadata: { status: result.series.status, public: result.series.public, articleCount: result.series.articleCount },
  });
  return { ok: true as const, series: result.series };
});
