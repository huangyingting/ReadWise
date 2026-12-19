import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { ANALYTICS_EVENT_TYPES, recordEventOncePerArticle } from "@/lib/analytics/events";
import { getOrCreateTranslation } from "@/lib/translation";
import { requireReadableArticleForAI } from "@/lib/reader/route-guard";
import { requireSupportedTargetLanguage, requireTranslationResult } from "@/lib/reader/translation-http";

export const POST = defineV1Route(endpoints.translateArticle, async ({ params, body, session }) => {
  const { context } = await requireReadableArticleForAI(params.id, session.user);
  requireSupportedTargetLanguage(body.lang);
  const result = requireTranslationResult(await getOrCreateTranslation(params.id, body.lang, context));
  await recordEventOncePerArticle({ type: ANALYTICS_EVENT_TYPES.translationUse, articleId: params.id, properties: { kind: "article", lang: body.lang } });
  return result;
});
