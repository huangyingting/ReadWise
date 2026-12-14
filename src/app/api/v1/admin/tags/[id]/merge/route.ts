import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { mergeTags } from "@/lib/admin/tags";
import { revalidateTagsCache } from "@/lib/cache";
import { AUDIT_ACTIONS } from "@/lib/security/audit";

/** Moves a tag's articles onto `targetId` and deletes it; audited against the target tag. */
export const POST = defineV1Route(endpoints.adminMergeTag, async ({ req, params, body, session, requestId }) => {
  const result = await mergeTags(params.id, body.targetId, (merged) => ({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminTagMerge,
    targetType: "tag",
    targetId: body.targetId,
    metadata: { sourceTagId: params.id, moved: merged.moved },
  }));
  if (!result.ok) throw new ApiError(result.status, result.error);
  revalidateTagsCache();
  return { ok: true as const, moved: result.moved };
});
