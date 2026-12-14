import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { batchNarrationTextBasis, prepareNarrationText } from "@/lib/speech/text-basis";

export const runtime = "nodejs";

/**
 * Full narration text for on-device synthesis, extracted like stored
 * narration so word offsets map onto the rendered prose. No speech provider
 * is called.
 */
export const GET = defineV1Route(endpoints.getNarrationText, async ({ params, session }) => {
  const { article } = await requireReadableArticle(params.id, session.user);
  const { plainText } = prepareNarrationText(article.content, batchNarrationTextBasis(null));
  return { plainText };
});
