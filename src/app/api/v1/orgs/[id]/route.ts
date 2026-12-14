import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { CAPABILITIES } from "@/lib/rbac";
import { getOrganization } from "@/lib/org";
import { requireOrgCapabilityApi } from "@/lib/tenant-api";

export const GET = defineV1Route(endpoints.getOrganization, async ({ params, session }) => {
  await requireOrgCapabilityApi(session, params.id, CAPABILITIES.articlesRead);
  const organization = await getOrganization(params.id);
  if (!organization) throw new ApiError(404, "Organization not found");
  return { organization };
});
