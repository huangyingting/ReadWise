import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { prisma } from "@/lib/database/prisma";
import { createOrganization } from "@/lib/org";
import { listOrganizations } from "@/lib/admin/organizations";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

/** Every organization, searchable and sortable (platform oversight). */
export const GET = defineV1Route(endpoints.adminListOrganizations, async ({ query }) =>
  listOrganizations({ q: query.q ?? "", page: query.page, sort: query.sort, order: query.order }),
);

/** Creates an organization with the given user as its first OrgAdmin (the tenant command does the work). */
export const POST = defineV1Route(endpoints.adminCreateOrganization, async ({ req, body, session, requestId }) => {
  const owner = await prisma.user.findUnique({ where: { id: body.ownerUserId }, select: { id: true } });
  if (!owner) throw new ApiError(404, "Owner user not found");
  const { organization, membership } = await createOrganization({ name: body.name, slug: body.slug }, owner.id);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminOrganizationCreate,
    targetType: "organization",
    targetId: organization.id,
    metadata: { ownerUserId: owner.id, slug: organization.slug },
  });
  return { ok: true as const, organization, membership };
});
