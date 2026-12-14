import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { auditFor } from "@/lib/api-v1/audit";
import { addAssignmentCheck } from "@/lib/classroom/activities";
import { activityError } from "@/lib/classroom/activities-http";

/** Adds a check for understanding after a reading block (#1304). Audited. */
export const POST = defineV1Route(endpoints.addCheck, async ({ req, params, body, session, requestId }) => {
  const result = await addAssignmentCheck(
    session.user,
    params.id,
    { ...body, explanation: body.explanation ?? null, levelKey: body.levelKey ?? null },
    auditFor({ req, session, requestId }, "assignment_check"),
  );
  if (!result.ok) throw activityError(result);
  return { checkId: result.checkId };
});
