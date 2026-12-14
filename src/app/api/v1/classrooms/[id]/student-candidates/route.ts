import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { requireClassroomManageApi } from "@/lib/tenant-api";
import { searchClassroomStudentCandidates } from "@/lib/classroom";

export const GET = defineV1Route(endpoints.searchStudentCandidates, async ({ params, query, session }) => {
  const { classroom } = await requireClassroomManageApi(session, params.id);
  return { candidates: await searchClassroomStudentCandidates(params.id, classroom.orgId, query.q) };
});
