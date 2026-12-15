import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import {
  clientIpRateLimitPolicy,
  enforceRateLimitPolicy,
} from "@/lib/security/rate-limit/index";
import { captureError } from "@/lib/observability/errors";
import { routeGroupFromPath } from "@/lib/metrics";

/**
 * Client-side error sink (US-029). The browser error reporter
 * (src/components/shell/ClientErrorReporter.tsx) POSTs runtime errors and unhandled
 * promise rejections here so they land in the same structured server logs
 * (with the request id) as everything else. Public and best-effort: it always
 * answers `ok` (rate limiting is silent) and never blocks the page.
 */
type ClientErrorBody = {
  source?: string | null;
  stack?: string | null;
  url?: string | null;
};

type ScrubbedClientErrorReport = {
  source: string;
  stack?: string;
  route?: string;
};

const CLIENT_SOURCE_FALLBACK = "window";

/**
 * The app reports render, uncaught, fatal, and unhandled-rejection errors
 * (#1345) as their own groups; everything else is a generic client error.
 */
const MACHINE_REASON_BY_SOURCE: Record<string, string> = {
  "app.render": "app_render_error",
  "app.uncaught": "app_uncaught_error",
  "app.fatal": "app_fatal_error",
  "app.rejection": "app_unhandled_rejection",
};

/**
 * The standard JavaScript error classes are kept as the group name; anything
 * else (prose, or invented names that would mint new groups) is "ClientError".
 */
const ERROR_CLASS_NAMES = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "URIError",
  "EvalError",
  "AggregateError",
]);

/** Mask email addresses and long token-like strings to prevent PII in logs. */
function scrubClientText(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, "[token]");
}

/** Reduce an untrusted browser URL to a bounded, low-cardinality route group. */
function clientRouteGroup(url: string): string {
  try {
    const parsed = new URL(url, "http://client.invalid");
    return routeGroupFromPath(parsed.pathname);
  } catch {
    return "/other";
  }
}

function scrubClientReport(body: ClientErrorBody): ScrubbedClientErrorReport {
  return {
    source: body.source ?? CLIENT_SOURCE_FALLBACK,
    stack: body.stack ? scrubClientText(body.stack) : undefined,
    route: body.url ? clientRouteGroup(body.url) : undefined,
  };
}

const RATE_LIMITED = Symbol("rate-limited");
const CLIENT_ERROR_REPORT_RATE_LIMIT = clientIpRateLimitPolicy("public", {
  onExceeded: () => RATE_LIMITED,
});

export const POST = defineV1Route(endpoints.reportClientError, async ({ body, log, req }) => {
    // IP-based rate limit: excess reports are absorbed silently so the limit
    // is not revealed to clients.
    if ((await enforceRateLimitPolicy(CLIENT_ERROR_REPORT_RATE_LIMIT, { req })) === RATE_LIMITED) {
      return { ok: true as const };
    }
    const report = scrubClientReport(body);
    log.error("client.error", {
      failureReason: "client_error",
      clientSource: report.source,
      route: report.route,
    });
    // Funnel a controlled synthetic error into the backend-agnostic aggregator.
    // The client stack is used only to derive a safe top-frame filename inside
    // captureError; raw browser exception prose is never logged or exported.
    const clientError = new Error("client_error");
    clientError.name = ERROR_CLASS_NAMES.has(body.message) ? body.message : "ClientError";
    if (report.stack) clientError.stack = report.stack;
    captureError(clientError, {
      source: "client",
      severity: report.source === "app.fatal" ? "fatal" : "error",
      machineReason: MACHINE_REASON_BY_SOURCE[report.source] ?? "client_error",
      route: report.route,
      extra: { clientSource: report.source },
    });
    return { ok: true as const };
});
