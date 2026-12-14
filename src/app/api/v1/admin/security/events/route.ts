import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getRecentSecurityEvents } from "@/lib/security/events";

/**
 * The most recent security events from the in-memory ring buffer (newest
 * first): repeated 401/403s, rate-limit 429s, blocked cross-site requests,
 * admin mutations, and failed imports.
 */
export const GET = defineV1Route(endpoints.adminListSecurityEvents, ({ query }) => {
  const events = getRecentSecurityEvents(query.limit).filter(
    (event) => (!query.type || event.type === query.type) && (!query.severity || event.severity === query.severity),
  );
  return { events, count: events.length };
});
