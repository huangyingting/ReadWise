import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { createContentReport } from "@/lib/moderation/reports";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

/**
 * A learner reports a problem with an article. Deduplicated per (user,
 * article, reason) for an hour; no article or selected text is stored.
 */
export const POST = defineV1Route(endpoints.reportContent, async ({ req, body, session, requestId }) => {
  const result = await createContentReport({
    reporter: { id: session.user.id, role: session.user.role },
    articleId: body.articleId,
    reason: body.reason,
    note: body.note ?? null,
  });
  if (!result.ok) throw new ApiError(result.status, result.error);
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.userContentReport,
    targetType: "article",
    targetId: body.articleId,
    metadata: { reason: body.reason },
  });
  return { ok: true as const, reportId: result.reportId };
});
