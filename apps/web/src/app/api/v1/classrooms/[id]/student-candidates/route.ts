import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { requireClassroomManageApi } from "@/lib/api/tenant";
import { searchClassroomStudentCandidates } from "@/lib/classroom";

export const GET = defineV1Route(endpoints.searchStudentCandidates, async ({ params, query, session }) => {
  const { classroom } = await requireClassroomManageApi(session, params.id);
  return { candidates: await searchClassroomStudentCandidates(params.id, classroom.orgId, query.q) };
});
