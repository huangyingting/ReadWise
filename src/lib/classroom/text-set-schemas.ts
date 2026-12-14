/**
 * Error mapping for the Text Set API (#1308).
 */
import { ApiError } from "@/lib/errors/api-error";
import type { TextSetFailure } from "./text-sets";

const FAILURE_MESSAGES: Record<TextSetFailure["reason"], string> = {
  empty_items: "Add at least one article to the text set",
  invalid_articles: "One or more articles aren't available to this organization",
  invalid_classrooms: "Choose active classrooms you manage in this organization",
  forbidden: "Forbidden",
  not_found: "Text set not found",
};

export function textSetError(failure: TextSetFailure): ApiError {
  return new ApiError(failure.status, FAILURE_MESSAGES[failure.reason]);
}
