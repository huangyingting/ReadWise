import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { CAPABILITIES } from "@/lib/access/rbac";
import { createClassroom, listArchivedClassroomsForTeacher, listClassroomsForTeacher } from "@/lib/classroom";
import { requireOrgCapabilityApi } from "@/lib/api/tenant";

/** Classrooms the caller teaches or manages (RW-061). */
export const GET = defineV1Route(endpoints.listClassrooms, async ({ query, session }) => ({
  classrooms:
    query.archived === "true"
      ? await listArchivedClassroomsForTeacher(session.user.id)
      : await listClassroomsForTeacher(session.user.id),
}));

/** Requires `classroom.manage` in the organization; the creator becomes the teacher. */
export const POST = defineV1Route(endpoints.createClassroom, async ({ body, session }) => {
  await requireOrgCapabilityApi(session, body.orgId, CAPABILITIES.classroomManage);
  return { classroom: await createClassroom({ orgId: body.orgId, name: body.name, teacherId: session.user.id }) };
});
