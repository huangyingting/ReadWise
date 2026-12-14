import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { submitPlacementAttempt } from "@/lib/learning/placement-attempt";
import { loadPlacementPassage } from "@/lib/learning/placement-passage";

/**
 * Cold-start reading placement (#806). The passage is rendered client-side
 * only; submissions carry counts and controlled levels, never text, and upsert
 * the single per-user placement result.
 */
export const GET = defineV1Route(endpoints.getPlacementPassage, async ({ query }) => {
  const passage = await loadPlacementPassage(query.seedLevel);
  return passage ? { available: true as const, passage } : { available: false as const };
});

export const POST = defineV1Route(endpoints.submitPlacement, async ({ body, session }) => {
  const result = await submitPlacementAttempt(session.user.id, {
    ...body,
    skipped: body.skipped ?? undefined,
    attempt: body.attempt ?? undefined,
  });
  if (!result.ok && result.reason === "invalid-counts") {
    throw new ApiError(400, "correctCount cannot exceed totalCount");
  }
  if (!result.ok) throw new ApiError(404, "Article not found in public library");
  return result;
});
