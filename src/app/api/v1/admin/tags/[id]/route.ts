import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { deleteTag, renameTag } from "@/lib/admin/tags";
import { revalidateTagsCache } from "@/lib/cache";
import { AUDIT_ACTIONS } from "@/lib/security/audit";

export const PATCH = defineV1Route(endpoints.adminRenameTag, async ({ req, params, body, session, requestId }) => {
  const result = await renameTag(params.id, body.name, (renamed) => ({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminTagRename,
    targetType: "tag",
    targetId: params.id,
    metadata: { changed: renamed.changed },
  }));
  if (!result.ok) throw new ApiError(result.status, result.error);
  revalidateTagsCache();
  return { ok: true as const };
});

export const DELETE = defineV1Route(endpoints.adminDeleteTag, async ({ req, params, session, requestId }) => {
  const result = await deleteTag(params.id, (deleted) => ({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminTagDelete,
    targetType: "tag",
    targetId: params.id,
    metadata: { articleCount: deleted.articleCount },
  }));
  if (!result.ok) throw new ApiError(result.status, result.error);
  revalidateTagsCache();
  return { ok: true as const };
});
