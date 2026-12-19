import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { explainGrammar } from "@/lib/reader/grammar";
import { requireReadableArticleForAI } from "@/lib/reader/route-guard";
import { recordLearnerEvidence } from "@/lib/learning/learner-evidence";

const DEFAULT_ARTICLE_DIFFICULTY = "B1";

export const POST = defineV1Route(endpoints.explainGrammar, async ({ params, body, session }) => {
  const { article } = await requireReadableArticleForAI(params.id, session.user);
  const result = await explainGrammar(
    params.id,
    body.phrase,
    body.contextSentence ?? "",
    article.difficulty ?? DEFAULT_ARTICLE_DIFFICULTY,
  );
  // Best-effort: engaging with grammar help is mild grammar-skill evidence.
  await recordLearnerEvidence(session.user.id, { activity: "grammar-help-used" });
  return result;
});
