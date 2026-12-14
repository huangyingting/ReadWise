import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { assignTextSet } from "@/lib/classroom/text-sets";
import { textSetError } from "@/lib/classroom/text-set-schemas";
import { textSetAudit } from "@/lib/classroom/text-set-audit";

/**
 * Assigns every article in the set to each classroom as a linked unit. All
 * classrooms must be active, in the set's organization, and managed by the
 * caller. Audited.
 */
export const POST = defineV1Route(endpoints.assignTextSet, async ({ req, params, body, session, requestId }) => {
  const result = await assignTextSet(
    params.id,
    session.user,
    { classroomIds: body.classroomIds, dueDate: body.dueDate ?? undefined },
    textSetAudit({ req, session, requestId }),
  );
  if (!result.ok) throw textSetError(result);
  return result;
});
