/**
 * Error mapping for assignment reading activities (#1304).
 */
import { ApiError } from "@/lib/errors/api-error";
import type { ActivityFailure } from "./activities";

const MESSAGES: Record<ActivityFailure["reason"], string> = {
  invalid_option: "Choose one of the options",
  invalid_activity: "Add a question and distinct options",
  forbidden: "Forbidden",
  not_found: "Not found",
  already_answered: "You already answered this check",
  archived: "Classroom is archived",
};

export function activityError(failure: ActivityFailure): ApiError {
  return new ApiError(failure.status, MESSAGES[failure.reason]);
}
