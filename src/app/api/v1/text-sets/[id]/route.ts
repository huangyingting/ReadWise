import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { deleteTextSet, getTextSetForViewer, updateTextSet } from "@/lib/classroom/text-sets";
import { textSetError } from "@/lib/classroom/text-set-schemas";
import { textSetAudit } from "@/lib/classroom/text-set-audit";

/** A visible text set (cross-organization sets are 404). */
export const GET = defineV1Route(endpoints.getTextSet, async ({ params, session }) => {
  const textSet = await getTextSetForViewer(params.id, session.user);
  if (!textSet) throw new ApiError(404, "Text set not found");
  return { textSet };
});

/** Replaces fields and ordered items. Owner, or an org admin for shared sets. Audited. */
export const PATCH = defineV1Route(endpoints.updateTextSet, async ({ req, params, body, session, requestId }) => {
  const result = await updateTextSet(params.id, session.user, body, textSetAudit({ req, session, requestId }));
  if (!result.ok) throw textSetError(result);
  return { ok: true as const };
});

/** Deletes the set; linked assignments stay but lose their unit link. Audited. */
export const DELETE = defineV1Route(endpoints.deleteTextSet, async ({ req, params, session, requestId }) => {
  const result = await deleteTextSet(params.id, session.user, textSetAudit({ req, session, requestId }));
  if (!result.ok) throw textSetError(result);
  return { ok: true as const };
});
