import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { getOrCreateArticleVocabulary } from "@/lib/vocabulary/service";
import { requireReadableArticleForAI } from "@/lib/reader/route-guard";
import { frequencyTier } from "@/lib/lexical/frequency";

export const POST = defineV1Route(endpoints.getArticleVocabulary, async ({ params, session }) => {
  const { context } = await requireReadableArticleForAI(params.id, session.user);
  const result = await getOrCreateArticleVocabulary(params.id, session.user.id, context);
  if (!result) throw new ApiError(404, "Article not found");
  // Frequency tiers are server-computed (`@/lib/lexical/frequency` is server-only).
  return { ...result, items: result.items.map((item) => ({ ...item, frequencyTier: frequencyTier(item.word) })) };
});
