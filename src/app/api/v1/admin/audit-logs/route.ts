import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { AUDIT_ACTIONS, listAuditLogs, tryRecordAuditFromRequest } from "@/lib/security/audit";

/** The audit log; each read is itself audited with its filters. */
export const GET = defineV1Route(endpoints.adminListAuditLogs, async ({ req, query, session, requestId }) => {
  const filters = {
    page: query.page,
    pageSize: query.pageSize,
    action: query.action ?? null,
    actorId: query.actorId ?? null,
    targetType: query.targetType ?? null,
  };
  await tryRecordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminAuditLogRead,
    targetType: "audit_log",
    targetId: null,
    metadata: filters,
  });
  return listAuditLogs(filters);
});
