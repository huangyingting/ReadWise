import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getOrganizationDetail } from "@/lib/admin/organizations";

/**
 * One organization's members and classrooms. Member and classroom changes use
 * the tenant endpoints (`/api/v1/orgs/*`, `/api/v1/classrooms/*`), which grant
 * system admins the super-user bypass.
 */
export const GET = defineV1Route(endpoints.adminGetOrganization, async ({ params }) => {
  const organization = await getOrganizationDetail(params.id);
  if (!organization) throw new ApiError(404, "Organization not found");
  return { organization };
});
