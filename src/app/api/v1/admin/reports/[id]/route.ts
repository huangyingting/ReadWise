import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { updateReportStatus, ContentReportStatus } from "@/lib/moderation/reports";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

/** Resolves or dismisses a report; audited. */
export const PATCH = defineV1Route(endpoints.adminUpdateReport, async ({ req, params, body, session, requestId }) => {
  const result = await updateReportStatus({ reportId: params.id, status: body.status, resolvedBy: session.user.id });
  if (!result.ok) throw new ApiError(result.status, result.error);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: body.status === ContentReportStatus.DISMISSED ? AUDIT_ACTIONS.adminReportDismiss : AUDIT_ACTIONS.adminReportResolve,
    targetType: "content_report",
    targetId: params.id,
    metadata: { status: body.status },
  });
  return { ok: true as const, reportId: result.reportId, status: result.status };
});
