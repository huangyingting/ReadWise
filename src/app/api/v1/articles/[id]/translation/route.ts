import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getOrCreateTranslation } from "@/lib/translation";
import { requireReadableArticleForAI } from "@/lib/reader/route-guard";
import { requireSupportedTargetLanguage, requireTranslationResult } from "@/lib/reader/translation-http";

export const POST = defineV1Route(endpoints.translateArticle, async ({ params, body, session }) => {
  const { context } = await requireReadableArticleForAI(params.id, session.user);
  requireSupportedTargetLanguage(body.lang);
  return requireTranslationResult(await getOrCreateTranslation(params.id, body.lang, context));
});
