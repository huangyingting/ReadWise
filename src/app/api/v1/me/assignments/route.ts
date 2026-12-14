import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { listAssignmentsForStudent } from "@/lib/classroom";

/** The caller's live assignments, with only their own completion state. */
export const GET = defineV1Route(endpoints.listMyAssignments, async ({ session }) => ({
  assignments: await listAssignmentsForStudent(session.user.id),
}));
