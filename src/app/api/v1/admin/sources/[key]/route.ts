import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { setContentSourceEnabled, summarizeSourceHealth } from "@/lib/scraper/sources";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

/** Enables or disables a content source (the scraper checks it before crawling); audited. */
export const PATCH = defineV1Route(endpoints.adminToggleSource, async ({ req, params, body, session, requestId }) => {
  const source = await setContentSourceEnabled(params.key, body.enabled);
  if (!source) throw new ApiError(404, "Content source not found");
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminSourceToggle,
    targetType: "content_source",
    targetId: source.providerKey,
    metadata: { enabled: source.enabled },
  });
  return { ok: true as const, source: { ...source, health: summarizeSourceHealth(source) } };
});
