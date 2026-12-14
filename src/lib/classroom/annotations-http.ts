/**
 * Error mapping for the classroom annotations API (#1307).
 */
import { ApiError } from "@/lib/errors/api-error";
import type { AnnotationFailure } from "./annotations";

const MESSAGES: Record<AnnotationFailure["reason"], string> = {
  invalid_anchor: "Choose a passage from the article",
  empty_response: "Write a reply or choose a passage",
  forbidden: "Forbidden",
  not_found: "Not found",
  archived: "Classroom is archived",
};

export function annotationError(failure: AnnotationFailure): ApiError {
  return new ApiError(failure.status, MESSAGES[failure.reason]);
}
