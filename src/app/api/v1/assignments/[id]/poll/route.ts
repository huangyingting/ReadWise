import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { auditFor } from "@/lib/api-v1/audit";
import { deleteAssignmentPoll, saveAssignmentPoll } from "@/lib/classroom/activities";
import { activityError } from "@/lib/classroom/activities-http";

/** Creates or replaces the pre-reading poll (#1304). Classroom managers; audited. */
export const PUT = defineV1Route(endpoints.savePoll, async ({ req, params, body, session, requestId }) => {
  const result = await saveAssignmentPoll(session.user, params.id, body, auditFor({ req, session, requestId }, "assignment_poll"));
  if (!result.ok) throw activityError(result);
  return { pollId: result.pollId };
});

export const DELETE = defineV1Route(endpoints.deletePoll, async ({ req, params, session, requestId }) => {
  const result = await deleteAssignmentPoll(session.user, params.id, auditFor({ req, session, requestId }, "assignment_poll"));
  if (!result.ok) throw activityError(result);
  return { ok: true as const };
});
