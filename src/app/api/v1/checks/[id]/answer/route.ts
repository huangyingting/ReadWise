import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { answerCheck } from "@/lib/classroom/activities";
import { activityError } from "@/lib/classroom/activities-http";

/** Grades a student's first answer to a check for understanding (#1304). */
export const POST = defineV1Route(endpoints.answerCheck, async ({ params, body, session }) => {
  const result = await answerCheck(session.user, params.id, body.selectedIndex);
  if (!result.ok) throw activityError(result);
  return { result: result.result };
});
