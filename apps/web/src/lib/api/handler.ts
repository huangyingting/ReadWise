/**
 * Shared API handler wrapper (US-028). Every route handler is built with one of
 * {@link createHandler} (auth required), {@link createAdminHandler} (admin only)
 * or {@link createPublicHandler} (explicitly unauthenticated). The wrapper
 * centralizes:
 *   - authentication (session/admin via `@/lib/api/auth`, or explicit public),
 *   - request-id generation + structured request/response logging,
 *   - schema validation of body / params / query (untrusted ids never trusted),
 *   - error formatting — controlled {@link ApiError}s surface their message,
 *     everything else is logged in full and returned as a generic 500 in
 *     production so internals are never leaked.
 */
import { NextResponse } from "next/server";
import type { Session } from "next-auth";
// Namespace import (not named) so test mocks that only stub a subset of
// `@/lib/api/auth`'s exports don't fail ESM named-binding resolution. The
// capability path is only invoked for capability-gated routes.
import * as apiAuth from "@/lib/api/auth";
import { ApiError, type ApiErrorExtra } from "@/lib/api/api-error";
import { CAPABILITIES, type Capability } from "@/lib/access/rbac";
import type { Schema } from "@/lib/api/validation";
import {
  createLogger,
  getRequestContext,
  runWithRequestContext,
  setRequestContext,
  type StructuredLogger,
} from "@/lib/observability/logger";
import { recordApiRequest, routeGroupFromPath } from "@/lib/metrics";
import { withSpan, setSpanAttributes, recordSpanError } from "@/lib/observability/tracing";
import { captureError } from "@/lib/observability/errors";
import { slowRequestMs } from "@/lib/runtime-config/observability";
import { bearerToken } from "@/lib/auth/device-sessions";
import { CLIENT_HEADER, parseClientTag } from "@readwise/contracts";
import { AUDIT_ACTIONS, auditRequestInfo, tryRecordAuditLog } from "@/lib/security/audit";
import { checkSameOrigin, isStateChangingMethod } from "@/lib/security/csrf";
import { readBoundedText } from "@/lib/security/request-body";
import { clientIp } from "@/lib/security/client-ip";
import { recordSecurityEvent, SECURITY_EVENT_TYPES } from "@/lib/security/events";
import { OFFLINE_ACTOR_HEADER } from "@/lib/offline/offline-sync";

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Throw from a handler to return a controlled, client-safe error response. */
export { ApiError };

/** Request-scoped logger handed to every handler (see {@link createLogger}). */
export type RequestLogger = StructuredLogger;

/**
 * Authentication mode for API route handlers.
 *
 * | Value          | Who can call                          |
 * |----------------|---------------------------------------|
 * | `"public"`     | Anyone (no auth check)                |
 * | `"session"`    | Authenticated users only              |
 * | `"admin"`      | Admin role via `adminAccess` cap      |
 * | `"capability"` | Session + specific named capability   |
 */
export type AuthMode = "public" | "session" | "admin" | "capability";

type RouteContext = { params?: Promise<Record<string, string>> };

export type HandlerContext<B, P, Q, S extends Session | null> = {
  req: Request;
  session: S;
  body: B;
  params: P;
  query: Q;
  requestId: string;
  log: RequestLogger;
};

type HandlerConfig<B, P, Q> = {
  body?: Schema<B>;
  params?: Schema<P>;
  query?: (params: URLSearchParams) => import("@/lib/api/validation").ValidationResult<Q>;
};

type Handler<B, P, Q, S extends Session | null> = (
  ctx: HandlerContext<B, P, Q, S>,
) => Promise<Response> | Response;

function jsonError(
  status: number,
  message: string,
  requestId: string,
  extra: ApiErrorExtra = {},
): NextResponse {
  const res = NextResponse.json(
    {
      error: message,
      requestId,
      ...(extra.code ? { code: extra.code } : {}),
      ...(extra.details ? { details: extra.details } : {}),
    },
    { status },
  );
  res.headers.set("x-request-id", requestId);
  return res;
}

function withRequestId(res: Response, requestId: string): Response {
  res.headers.set("x-request-id", requestId);
  return res;
}

/**
 * Which client is calling (#1344): the app names itself and its version in
 * `x-readwise-client` (malformed values are ignored). A bearer request without
 * it is tagged with its device session's platform once the token resolves; a
 * request with neither comes from the web app.
 */
function clientContext(req: Request): { client?: string; appVersion?: string } {
  const tag = parseClientTag(req.headers.get(CLIENT_HEADER));
  if (tag) return tag;
  return bearerToken(req) ? {} : { client: "web" };
}

function requestIdFor(req: Request): string {
  const inboundId = req.headers.get("x-request-id") ?? "";
  // Accept an inbound x-request-id only if it is a valid UUID v4 to prevent
  // log injection or correlation confusion via a crafted header value.
  return UUID_V4_RE.test(inboundId) ? inboundId : crypto.randomUUID();
}

/**
 * Largest JSON body any route accepts (2 MiB). The biggest legitimate payload
 * is a 200k-character pasted-text import; the cap stops anonymous callers from
 * making the server buffer unbounded bodies (no proxy in front enforces one).
 */
export const MAX_JSON_BODY_BYTES = 2 * 1024 * 1024;

type JsonBodyResult = { ok: true; value: unknown } | { ok: false; status: 400 | 413 };

/** Parse a JSON request body without buffering more than {@link MAX_JSON_BODY_BYTES}. */
async function readJsonBody(req: Request): Promise<JsonBodyResult> {
  const text = await readBoundedText(req, MAX_JSON_BODY_BYTES);
  if (text === null) return { ok: false, status: 413 };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400 };
  }
}

/**
 * Emit a security event for a denied/limited response status (RW-029). Covers
 * the 401/403/429 surfaces produced by the wrapper so repeated auth failures
 * and rate-limit hits are consistently monitored + alertable.
 */
function recordStatusSecurityEvent(input: {
  status: number;
  route: string;
  method: string;
  req: Request;
  actorId?: string | null;
}): void {
  let type: string;
  let severity: "low" | "medium";
  if (input.status === 401) {
    type = SECURITY_EVENT_TYPES.unauthorized;
    severity = "low";
  } else if (input.status === 403) {
    type = SECURITY_EVENT_TYPES.forbidden;
    severity = "medium";
  } else if (input.status === 429) {
    type = SECURITY_EVENT_TYPES.rateLimited;
    severity = "medium";
  } else {
    return;
  }
  recordSecurityEvent({
    type,
    severity,
    status: input.status,
    route: input.route,
    actorId: input.actorId ?? undefined,
    ip: clientIp(input.req),
    meta: { method: input.method },
  });
}

function build<B, P, Q, S extends Session | null>(
  auth: AuthMode,
  config: HandlerConfig<B, P, Q>,
  handler: Handler<B, P, Q, S>,
  capability?: Capability,
) {
  return async (req: Request, routeCtx?: unknown): Promise<Response> => {
    const ctx = (routeCtx ?? {}) as RouteContext;
    const requestId = requestIdFor(req);
    const url = new URL(req.url);
    return runWithRequestContext(
      { requestId, method: req.method, path: url.pathname, ...clientContext(req) },
      () => handleRequest(),
    );

    async function handleRequest(): Promise<Response> {
      const log = createLogger("api");
      const startedAt = Date.now();
      const routeGroup = routeGroupFromPath(url.pathname);

      return withSpan(
        `${req.method} ${routeGroup}`,
        {
          "readwise.route": routeGroup,
          "readwise.method": req.method,
          "http.request.method": req.method,
          "url.path": url.pathname,
        },
        async (span) => {
          const complete = (response: Response): Response => {
            const durationMs = Date.now() - startedAt;
            recordApiRequest({
              method: req.method,
              route: url.pathname,
              status: response.status,
              durationMs,
            });
            setSpanAttributes(span, {
              "readwise.status": response.status,
              "http.response.status_code": response.status,
              "readwise.duration_ms": durationMs,
            });
            log.info("request.complete", {
              routeGroup,
              status: response.status,
              durationMs,
            });
            // Time spent waiting on AI providers is expected to be long and is
            // tracked by the AI ledger; a request is slow when the rest is.
            const slowMs = slowRequestMs();
            const aiMs = getRequestContext()?.aiMs ?? 0;
            if (slowMs > 0 && durationMs - aiMs >= slowMs) {
              log.warn("request.slow", { routeGroup, status: response.status, durationMs, thresholdMs: slowMs });
            }
            return withRequestId(response, requestId);
          };

          try {
            // 0) CSRF defense-in-depth: reject cross-site state-changing
            //    requests before doing any work (covers public + auth routes).
            const csrf = checkSameOrigin(req);
            if (!csrf.ok) {
              recordSecurityEvent({
                type: SECURITY_EVENT_TYPES.csrfBlocked,
                severity: "medium",
                status: 403,
                route: routeGroup,
                ip: clientIp(req),
                meta: { method: req.method, origin: csrf.origin, reason: csrf.reason },
              });
              return complete(jsonError(403, "Cross-site request blocked", requestId));
            }

            // 1) Authentication — public routes are explicitly exempt. Admin
            //    and capability routes share the same audit/security treatment
            //    (a denied capability check is a denied admin-area access).
            let session: Session | null = null;
            if (auth === "admin" || auth === "capability") {
              const result =
                auth === "capability" && capability
                  ? await apiAuth.requireCapabilityApi(capability, req)
                  : await apiAuth.requireCapabilityApi(CAPABILITIES.adminAccess, req);
              if (result.error) {
                await tryRecordAuditLog({
                  action: AUDIT_ACTIONS.securityAdminAccessDenied,
                  actorId: result.session?.user?.id ?? null,
                  actorRole: result.session?.user?.role ?? null,
                  targetType: "route",
                  targetId: routeGroup,
                  requestId,
                  metadata: {
                    status: result.error.status,
                    method: req.method,
                    ...(capability ? { capability } : {}),
                  },
                  ...auditRequestInfo(req),
                });
                recordStatusSecurityEvent({
                  status: result.error.status,
                  route: routeGroup,
                  method: req.method,
                  req,
                  actorId: result.session?.user?.id ?? null,
                });
                return complete(result.error);
              }
              session = result.session;
            } else if (auth === "session") {
              const result = await apiAuth.requireSessionApi(req);
              if (result.error) {
                recordStatusSecurityEvent({
                  status: result.error.status,
                  route: routeGroup,
                  method: req.method,
                  req,
                });
                return complete(result.error);
              }
              session = result.session;
            }
            if (session?.user?.id) setRequestContext({ userId: session.user.id });
            const expectedOfflineActor = req.headers.get(OFFLINE_ACTOR_HEADER);
            if (
              auth !== "public" &&
              expectedOfflineActor &&
              expectedOfflineActor !== session?.user?.id
            ) {
              return complete(new Response(null, { status: 204 }));
            }

            // 2) Validate route params (untrusted ids from the URL).
            let params = {} as P;
            if (config.params) {
              const raw = ctx.params ? await ctx.params : {};
              const res = config.params(raw);
              if (!res.ok) return complete(jsonError(400, res.error, requestId));
              params = res.value;
            }

            // 3) Validate query string.
            let query = {} as Q;
            if (config.query) {
              const res = config.query(url.searchParams);
              if (!res.ok) return complete(jsonError(400, res.error, requestId));
              query = res.value;
            }

            // 4) Parse + validate JSON body.
            let body = undefined as B;
            if (config.body) {
              const parsed = await readJsonBody(req);
              if (!parsed.ok) {
                const message =
                  parsed.status === 413 ? "Request body too large" : "Invalid JSON body";
                return complete(jsonError(parsed.status, message, requestId));
              }
              const res = config.body(parsed.value);
              if (!res.ok) return complete(jsonError(400, res.error, requestId));
              body = res.value;
            }

            const response = await handler({
              req,
              session: session as S,
              body,
              params,
              query,
              requestId,
              log,
            });

            // A successful admin/capability mutation is a security-relevant
            // change — record it for monitoring (it is also audited inside the
            // route handler).
            if (
              (auth === "admin" || auth === "capability") &&
              isStateChangingMethod(req.method) &&
              response.status < 400
            ) {
              recordSecurityEvent({
                type: SECURITY_EVENT_TYPES.adminMutation,
                severity: "medium",
                status: response.status,
                route: routeGroup,
                actorId: session?.user?.id ?? undefined,
                ip: clientIp(req),
                meta: { method: req.method },
              });
            }

            return complete(response);
          } catch (err) {
            if (err instanceof ApiError) {
              log.warn("request.handled_error", {
                status: err.status,
                error: err.message,
                durationMs: Date.now() - startedAt,
              });
              recordStatusSecurityEvent({
                status: err.status,
                route: routeGroup,
                method: req.method,
                req,
              });
              return complete(jsonError(err.status, err.message, requestId, { code: err.code, details: err.details }));
            }
            // Unexpected: record on the span, aggregate the error (grouped,
            // redacted, alertable), log internals, return a generic response in
            // production. The ambient request context supplies requestId/userId.
            recordSpanError(span, err);
            captureError(err, {
              source: "server",
              severity: "error",
              machineReason: "request_unhandled_error",
              route: routeGroup,
            });
            log.error("request.unhandled_error", {
              machineReason: "request_unhandled_error",
              durationMs: Date.now() - startedAt,
            });
            const message = process.env.NODE_ENV === "production"
              ? "Internal server error"
              : err instanceof Error
                ? err.message
                : "Internal server error";
            return complete(jsonError(500, message, requestId));
          }
        },
      );
    }
  };
}

/** Authenticated handler — `ctx.session` is guaranteed non-null. */
export function createHandler<B = undefined, P = Record<string, never>, Q = Record<string, never>>(
  config: HandlerConfig<B, P, Q>,
  handler: Handler<B, P, Q, Session>,
) {
  return build("session", config, handler);
}

/** Admin-only handler — non-admins get 401/403 before the handler runs. */
export function createAdminHandler<B = undefined, P = Record<string, never>, Q = Record<string, never>>(
  config: HandlerConfig<B, P, Q>,
  handler: Handler<B, P, Q, Session>,
) {
  return build("admin", config, handler);
}

/** Explicitly public handler — `ctx.session` is null. */
export function createPublicHandler<B = undefined, P = Record<string, never>, Q = Record<string, never>>(
  config: HandlerConfig<B, P, Q>,
  handler: Handler<B, P, Q, null>,
) {
  return build("public", config, handler);
}

/**
 * Capability-gated handler (RW-011/RW-051+). Requires the session to hold the
 * named {@link Capability}: an unauthenticated request gets 401, an
 * authenticated request lacking the capability gets 403 — both BEFORE the
 * handler runs. Use this for admin-area routes that should be gated on a
 * specific capability (e.g. `analytics.view`, `support.assist`) instead of the
 * umbrella admin role. `ctx.session` is guaranteed non-null in the handler.
 */
export function createCapabilityHandler<B = undefined, P = Record<string, never>, Q = Record<string, never>>(
  capability: Capability,
  config: HandlerConfig<B, P, Q>,
  handler: Handler<B, P, Q, Session>,
) {
  return build("capability", config, handler, capability);
}
