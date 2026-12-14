import { buildUrl, endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getOrCreateArticleSpeech } from "@/lib/speech";
import { requireReadableArticleForAI } from "@/lib/reader/route-guard";

export const runtime = "nodejs";

export const POST = defineV1Route(endpoints.prepareNarration, async ({ params, session }) => {
  const { context } = await requireReadableArticleForAI(params.id, session.user);
  const result = await getOrCreateArticleSpeech(params.id, context);
  if (!result) throw new ApiError(404, "Article not found");
  return {
    ...result,
    audioUrl: result.fallback ? null : buildUrl(endpoints.getNarrationAudio, { params: { id: params.id } }),
  };
});
