import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { AUDIT_ACTIONS } from "@/lib/security/audit";
import { deleteArticleLevel, saveArticleLevel } from "@/lib/article-levels/authoring";

/**
 * Creates or replaces an adapted reading level from a headline and plain-text
 * paragraphs. Audited (ids, level, measured metrics — never the text) in the
 * save's transaction.
 */
export const PUT = defineV1Route(endpoints.adminSaveArticleLevel, async ({ req, params, body, session, requestId }) => {
  const result = await saveArticleLevel(params.id, params.level, body, {
    actorId: session.user.id,
    source: "manual",
    audit: (level) => ({
      req,
      session,
      requestId,
      action: AUDIT_ACTIONS.adminArticleLevelSave,
      targetType: "article",
      targetId: params.id,
      metadata: { level: params.level, wordCount: level.wordCount, lexileApprox: level.lexileApprox },
    }),
  });
  if (!result.ok) {
    throw new ApiError(result.status, result.reason === "not_found" ? "Article not found" : "Add a headline and at least one paragraph");
  }
  return { level: result.level };
});

/** Removes an adapted reading level and its quiz; audited in the same transaction. */
export const DELETE = defineV1Route(endpoints.adminDeleteArticleLevel, async ({ req, params, session, requestId }) => {
  const deleted = await deleteArticleLevel(params.id, params.level, () => ({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminArticleLevelDelete,
    targetType: "article",
    targetId: params.id,
    metadata: { level: params.level },
  }));
  if (!deleted) throw new ApiError(404, "Reading level not found");
  return { ok: true as const };
});
