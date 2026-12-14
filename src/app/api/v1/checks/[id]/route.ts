import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { auditFor } from "@/lib/api-v1/audit";
import { deleteAssignmentCheck } from "@/lib/classroom/activities";
import { activityError } from "@/lib/classroom/activities-http";

/** Removes a check for understanding and its answers (#1304). Audited. */
export const DELETE = defineV1Route(endpoints.deleteCheck, async ({ req, params, session, requestId }) => {
  const result = await deleteAssignmentCheck(session.user, params.id, auditFor({ req, session, requestId }, "assignment_check"));
  if (!result.ok) throw activityError(result);
  return { ok: true as const };
});
