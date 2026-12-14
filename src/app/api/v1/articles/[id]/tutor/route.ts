import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { askTutor, clearTutor, getTutorMessages } from "@/lib/ai/tutor";
import { requireReadableArticle, requireReadableArticleForAI } from "@/lib/reader/route-guard";

export const GET = defineV1Route(endpoints.getTutorConversation, async ({ params, session }) => {
  await requireReadableArticle(params.id, session.user);
  return { messages: await getTutorMessages(session.user.id, params.id) };
});

/** Always answers: `fallback: true` means the AI provider was unavailable. */
export const POST = defineV1Route(endpoints.askTutor, async ({ params, body, session }) => {
  const { context } = await requireReadableArticleForAI(params.id, session.user);
  const result = await askTutor(session.user.id, params.id, body.question, context, body.paragraphContext ?? undefined);
  if (!result) throw new ApiError(404, "Article not found");
  return result;
});

export const DELETE = defineV1Route(endpoints.clearTutorConversation, async ({ params, session }) => {
  await requireReadableArticle(params.id, session.user);
  await clearTutor(session.user.id, params.id);
  return { ok: true as const };
});
