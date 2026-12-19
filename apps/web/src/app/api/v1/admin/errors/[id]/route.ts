import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { getErrorGroup, setErrorGroupStatus } from "@/lib/observability/error-groups";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

/** One error group with its daily trend and recent occurrences. */
export const GET = defineV1Route(endpoints.adminGetErrorGroup, async ({ params }) => {
  const group = await getErrorGroup(params.id);
  if (!group) throw new ApiError(404, "Error group not found");
  return {
    group: {
      ...group,
      firstSeenAt: group.firstSeenAt.toISOString(),
      lastSeenAt: group.lastSeenAt.toISOString(),
      regressedAt: group.regressedAt?.toISOString() ?? null,
      resolvedAt: group.resolvedAt?.toISOString() ?? null,
      occurrences: group.occurrences.map((occurrence) => ({ ...occurrence, occurredAt: occurrence.occurredAt.toISOString() })),
    },
  };
});

/** Resolves, ignores, or reopens an error group; audited. */
export const PATCH = defineV1Route(endpoints.adminUpdateErrorGroup, async ({ req, params, body, session, requestId }) => {
  const updated = await setErrorGroupStatus(params.id, body.status);
  if (!updated) throw new ApiError(404, "Error group not found");
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminErrorGroupStatus,
    targetType: "error_group",
    targetId: params.id,
    metadata: { status: body.status },
  });
  return { ok: true as const, id: updated.id, status: updated.status };
});
