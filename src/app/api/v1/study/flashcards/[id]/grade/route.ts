import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { gradeFlashcardForLearner } from "@/lib/study/grade";

export const POST = defineV1Route(endpoints.gradeFlashcard, async ({ params, body, session }) => {
  const result = await gradeFlashcardForLearner(session.user.id, params.id, body.grade);
  if (!result) throw new ApiError(404, "Flashcard not found");
  return { dueAt: result.dueAt ? result.dueAt.toISOString() : null, dueCount: result.dueCount };
});
