import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getScopedClassroomSkills } from "@/lib/analytics/classroom-access";

/**
 * Classroom reading-skills matrix (#1302). Teachers and system admins get
 * per-student rows; org admins get class totals only.
 */
export const GET = defineV1Route(endpoints.getClassroomSkills, async ({ params, session }) =>
  getScopedClassroomSkills({ classroomId: params.id, viewer: session.user }),
);
