import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getStudyPlanHistory } from "@/lib/learning/study-plan";

/** Weekly study-plan snapshots (derived goals and aggregate evidence only). */
export const GET = defineV1Route(endpoints.getStudyPlanHistory, async ({ query, session }) => ({
  history: await getStudyPlanHistory(session.user.id, { limit: query.limit }),
}));
