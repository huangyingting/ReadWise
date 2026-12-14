import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { convertHighlightToReviewCard } from "@/lib/learning/review-assets";

/**
 * Optional, low-pressure conversion (#812): turn one of the learner's own
 * highlights into a review card in the existing flashcard store. Idempotent —
 * converting the same passage again keeps the existing schedule.
 */
export const POST = defineV1Route(endpoints.createHighlightReviewCard, async ({ params, session }) => {
  const result = await convertHighlightToReviewCard(session.user.id, params.id);
  if (!result) throw new ApiError(404, "Highlight not found");
  return { cardId: result.cardId, dueAt: result.dueAt, created: result.created };
});
