import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { articleAccessContext, rebuildArticleAi } from "@/lib/article-library";
import { revalidateTagsCache } from "@/lib/cache";
import { AUDIT_ACTIONS } from "@/lib/security/audit";

/** Clears an article's AI-derived data so it regenerates; audited with the cleared counts. */
export const POST = defineV1Route(endpoints.adminRebuildArticle, async ({ req, params, session, requestId }) => {
  const result = await rebuildArticleAi(params.id, articleAccessContext(session.user), (rebuilt) => ({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminArticleRebuild,
    targetType: "article",
    targetId: params.id,
    metadata: rebuilt.cleared,
  }));
  if (!result) throw new ApiError(404, "Not found");
  revalidateTagsCache();
  return { ok: true as const, ...result };
});
