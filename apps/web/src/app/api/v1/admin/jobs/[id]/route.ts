import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { runJobAction, type JobActionName } from "@/lib/admin/jobs";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";
import { throwIfFailed } from "@/lib/utils/result";

const AUDIT_ACTION_FOR: Record<JobActionName, string> = {
  retry: AUDIT_ACTIONS.adminJobRetry,
  cancel: AUDIT_ACTIONS.adminJobCancel,
  archive: AUDIT_ACTIONS.adminJobArchive,
};

export const POST = defineV1Route(endpoints.adminRunJobAction, async ({ req, params, body, session, requestId }) => {
  const result = await runJobAction(params.id, body.action);
  throwIfFailed(result);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTION_FOR[body.action],
    targetType: "job",
    targetId: params.id,
    metadata: { action: result.action, previousStatus: result.previousStatus, type: result.job.type, status: result.job.status },
  });
  return {
    ok: true as const,
    action: result.action,
    job: { id: result.job.id, status: result.job.status, type: result.job.type },
  };
});
