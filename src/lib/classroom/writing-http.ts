/**
 * Error mapping for the Write Prompt API (#1305).
 */
import { ApiError } from "@/lib/errors/api-error";
import type { WriteFailure } from "./writing";

const MESSAGES: Record<WriteFailure["reason"], string> = {
  empty_response: "Write something before submitting",
  forbidden: "Forbidden",
  not_found: "Not found",
  locked: "This response was submitted and is waiting for your teacher",
  not_reviewable: "Only submitted responses can be reviewed",
  archived: "Classroom is archived",
};

export function writeError(failure: WriteFailure): ApiError {
  return new ApiError(failure.status, MESSAGES[failure.reason]);
}
