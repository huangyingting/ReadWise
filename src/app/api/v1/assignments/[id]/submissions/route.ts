import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { listAssignmentSubmissions } from "@/lib/classroom/writing";
import { writeError } from "@/lib/classroom/writing-http";

/** Submitted written responses (#1305) for classroom managers; drafts are never included. */
export const GET = defineV1Route(endpoints.listSubmissions, async ({ params, session }) => {
  const result = await listAssignmentSubmissions(params.id, session.user);
  if (!result.ok) throw writeError(result);
  return { assignment: result.assignment, submissions: result.submissions };
});
