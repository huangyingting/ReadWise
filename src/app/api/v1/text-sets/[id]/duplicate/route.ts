import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { duplicateTextSet } from "@/lib/classroom/text-sets";
import { textSetError } from "@/lib/classroom/text-set-schemas";
import { textSetAudit } from "@/lib/classroom/text-set-audit";

/** Copies a visible text set into a private set owned by the caller. Audited. */
export const POST = defineV1Route(endpoints.duplicateTextSet, async ({ req, params, session, requestId }) => {
  const result = await duplicateTextSet(params.id, session.user, textSetAudit({ req, session, requestId }));
  if (!result.ok) throw textSetError(result);
  return { ok: true as const, id: result.id };
});
