import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { deleteHighlight, updateHighlight } from "@/lib/annotations";

export const PATCH = defineV1Route(endpoints.updateHighlight, async ({ params, body, session }) => {
  const input: Parameters<typeof updateHighlight>[2] = {};
  if (body.note !== undefined) input.note = body.note;
  if (body.color !== undefined) input.color = body.color;
  // RW-043 — the updatedAt the client last saw, for conflict-aware note merging.
  if (body.baseUpdatedAt != null) input.baseUpdatedAt = body.baseUpdatedAt;
  const result = await updateHighlight(params.id, session.user.id, input);
  if (!result.ok) throw new ApiError(result.status, result.error);
  return { highlight: result.highlight, conflict: result.conflict };
});

export const DELETE = defineV1Route(endpoints.deleteHighlight, async ({ params, session }) => {
  return deleteHighlight(params.id, session.user.id);
});
