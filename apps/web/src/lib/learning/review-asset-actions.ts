/**
 * Client calls for the learner's optional review assets (see
 * `review-assets.ts` for the server side): turn a highlight into a flashcard,
 * and save the Today after-reading reflection as a highlight's note.
 */
import { endpoints } from "@readwise/contracts";
import { api } from "@/lib/api/web-client";

/** Adds a highlight to the flashcard deck; `created` is false when it was already there. */
export function addHighlightToFlashcards(highlightId: string) {
  return api.call(endpoints.createHighlightReviewCard, { params: { id: highlightId } });
}

/** Saves a one-sentence reflection as the note of one of the learner's highlights. */
export function saveTodayReflection(highlightId: string, sentence: string) {
  return api.call(endpoints.recordTodayReflection, { body: { highlightId, sentence: sentence.trim() } });
}
