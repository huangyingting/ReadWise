import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { translateSentence } from "@/lib/translation/sentence-translation";
import { requireReadableArticleForAI } from "@/lib/reader/route-guard";
import { requireSupportedTargetLanguage, requireTranslationResult } from "@/lib/reader/translation-http";

export const POST = defineV1Route(endpoints.translateSentence, async ({ params, body, session }) => {
  const { context } = await requireReadableArticleForAI(params.id, session.user);
  requireSupportedTargetLanguage(body.lang);
  return requireTranslationResult(await translateSentence(params.id, body.text, body.lang, context));
});
