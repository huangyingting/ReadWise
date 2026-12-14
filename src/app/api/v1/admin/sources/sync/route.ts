import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { syncContentSources } from "@/lib/scraper/sources";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

/** Inserts missing providers from the code registry and refreshes display metadata; audited. */
export const POST = defineV1Route(endpoints.adminSyncSources, async ({ req, session, requestId }) => {
  const result = await syncContentSources();
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminSourceSync,
    targetType: "content_source",
    metadata: { created: result.created, updated: result.updated, total: result.total },
  });
  return { ok: true as const, ...result };
});
