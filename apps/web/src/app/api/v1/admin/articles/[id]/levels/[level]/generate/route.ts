import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { prisma } from "@/lib/database/prisma";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";
import { enqueueLevelAdapt } from "@/lib/jobs/enqueue";
import { isAiConfigured } from "@/lib/ai";

/** Queues AI adaptation of a reading level; 503 with a manual-entry hint when AI is off. */
export const POST = defineV1Route(endpoints.adminGenerateArticleLevel, async ({ req, params, body, session, requestId }) => {
  const article = await prisma.article.findUnique({ where: { id: params.id }, select: { id: true } });
  if (!article) throw new ApiError(404, "Article not found");
  if (!isAiConfigured()) throw new ApiError(503, "AI is not configured — add this level manually");
  const replace = body.replace === true;
  const job = await enqueueLevelAdapt(params.id, params.level, { actorId: session.user.id, replace });
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminArticleLevelGenerate,
    targetType: "article",
    targetId: params.id,
    metadata: { level: params.level, jobId: job.id, replace },
  });
  return { queued: true as const, jobId: job.id };
});
