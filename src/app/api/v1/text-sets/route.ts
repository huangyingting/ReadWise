import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { createTextSet, listTextSetsForViewer } from "@/lib/classroom/text-sets";
import { textSetError } from "@/lib/classroom/text-set-schemas";
import { textSetAudit } from "@/lib/classroom/text-set-audit";

/** The caller's text sets and those shared in organizations where they teach (#1308). */
export const GET = defineV1Route(endpoints.listTextSets, async ({ session }) => listTextSetsForViewer(session.user));

/** Creates a text set in an organization where the caller teaches. Audited. */
export const POST = defineV1Route(endpoints.createTextSet, async ({ req, body, session, requestId }) => {
  const { organizationId, ...input } = body;
  const result = await createTextSet(session.user, organizationId, input, textSetAudit({ req, session, requestId }));
  if (!result.ok) throw textSetError(result);
  return { ok: true as const, id: result.id };
});
