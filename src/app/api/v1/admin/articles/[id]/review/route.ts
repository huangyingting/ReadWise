import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { reviewArticle } from "@/lib/article-library";
import { articleAccessContextForUser } from "@/lib/article-library/policy";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";
import { revalidateArticlesCache, revalidateTagsCache } from "@/lib/cache";

/**
 * Applies field corrections and a review verdict, appending a review history
 * row. Audited with the verdict and the changed field names.
 */
export const POST = defineV1Route(endpoints.adminReviewArticle, async ({ req, params, body, session, requestId }) => {
  const result = await reviewArticle({
    articleId: params.id,
    reviewerId: session.user.id,
    accessContext: await articleAccessContextForUser(session.user),
    ...body,
  });
  if (!result.ok) throw new ApiError(result.status, result.error);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminArticleReview,
    targetType: "article",
    targetId: params.id,
    metadata: { reviewState: result.reviewState, changed: Object.keys(result.changes) },
  });
  revalidateArticlesCache();
  revalidateTagsCache();
  return { ok: true as const, reviewState: result.reviewState, changes: result.changes };
});
