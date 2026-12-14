import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { throwIfFailed } from "@/lib/utils/result";
import { deleteReadingSeries, getSeriesForAdmin, updateReadingSeries } from "@/lib/engagement/series";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

/** Names of the fields an update set (values are never audited). */
function definedFields(body: Record<string, unknown>): string[] {
  return Object.keys(body)
    .filter((key) => body[key] !== undefined)
    .sort();
}

export const GET = defineV1Route(endpoints.adminGetSeries, async ({ params }) => {
  const series = await getSeriesForAdmin(params.id);
  if (!series) throw new ApiError(404, "Not found");
  return { series };
});

export const PATCH = defineV1Route(endpoints.adminUpdateSeries, async ({ req, params, body, session, requestId }) => {
  const result = await updateReadingSeries(params.id, body);
  throwIfFailed(result);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminSeriesUpdate,
    targetType: "series",
    targetId: params.id,
    metadata: {
      fields: definedFields(body),
      status: result.series.status,
      public: result.series.public,
      articleCount: result.series.articleCount,
    },
  });
  return { ok: true as const, series: result.series };
});

export const DELETE = defineV1Route(endpoints.adminDeleteSeries, async ({ req, params, session, requestId }) => {
  throwIfFailed(await deleteReadingSeries(params.id));
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminSeriesDelete,
    targetType: "series",
    targetId: params.id,
    metadata: {},
  });
  return { ok: true as const };
});
