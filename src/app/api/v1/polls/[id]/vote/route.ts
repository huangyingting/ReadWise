import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { votePoll } from "@/lib/classroom/activities";
import { activityError } from "@/lib/classroom/activities-http";

/** Records a student's pre-reading poll vote and returns the distribution (#1304). */
export const POST = defineV1Route(endpoints.votePoll, async ({ params, body, session }) => {
  const result = await votePoll(session.user, params.id, body.optionIndex);
  if (!result.ok) throw activityError(result);
  return { myVote: result.myVote, distribution: result.distribution };
});
