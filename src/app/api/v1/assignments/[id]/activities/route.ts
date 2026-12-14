import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getAssignmentActivities } from "@/lib/classroom/activities";
import { activityError } from "@/lib/classroom/activities-http";

/** The assignment's poll and checks with aggregate results (#1304), for classroom managers. */
export const GET = defineV1Route(endpoints.getAssignmentActivities, async ({ params, session }) => {
  const result = await getAssignmentActivities(session.user, params.id);
  if (!result.ok) throw activityError(result);
  return result.activities;
});
