import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { applyTakedown } from "@/lib/article-library";
import { articleAccessContextForUser } from "@/lib/article-library/policy";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";
import { revalidateArticlesCache } from "@/lib/cache";

/** Applies a rights/takedown state; non-active states force DRAFT so the article leaves public feeds. */
export const POST = defineV1Route(endpoints.adminTakedownArticle, async ({ req, params, body, session, requestId }) => {
  const result = await applyTakedown({
    articleId: params.id,
    state: body.state,
    note: body.note ?? null,
    rightsNote: body.rightsNote,
    reviewerId: session.user.id,
    accessContext: await articleAccessContextForUser(session.user),
  });
  if (!result.ok) throw new ApiError(result.status, result.error);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminArticleTakedown,
    targetType: "article",
    targetId: params.id,
    metadata: { previousState: result.previousState, state: result.state, status: result.status },
  });
  revalidateArticlesCache();
  return { ok: true as const, state: result.state, status: result.status };
});
