import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { articleAccessContext, deleteArticle } from "@/lib/article-library";
import { revalidateTagsCache } from "@/lib/cache";
import { AUDIT_ACTIONS } from "@/lib/security/audit";

export const DELETE = defineV1Route(endpoints.adminDeleteArticle, async ({ req, params, session, requestId }) => {
  const deleted = await deleteArticle(params.id, articleAccessContext(session.user), {
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminArticleDelete,
    targetType: "article",
    targetId: params.id,
  });
  if (!deleted) throw new ApiError(404, "Not found");
  revalidateTagsCache();
  return { ok: true as const };
});
