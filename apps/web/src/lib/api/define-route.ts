/**
 * `/api/v1` route builder (ADR-0011).
 *
 * Wraps the platform handler (auth, CSRF, body cap, logging, metrics, errors)
 * with the endpoint's contract: params, query, and body are validated by its
 * zod schemas, and the handler's result is parsed through the response schema
 * before it is sent, so undeclared fields never leave the server. A result that
 * does not match the contract is a server bug and surfaces as a 500.
 */
import { NextResponse } from "next/server";
import type { Session } from "next-auth";
import type { z } from "zod";
import type { Endpoint, EndpointParsedInput, EndpointResult } from "@readwise/contracts";
import {
  ApiError,
  createCapabilityHandler,
  createHandler,
  createPublicHandler,
  type RequestLogger,
} from "@/lib/api/handler";
import { CAPABILITIES, type Capability } from "@/lib/access/rbac";
import type { ValidationResult } from "@/lib/api/validation";

/** First zod issue as `field.path: message` (or `request: message`). */
export function formatZodError(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Invalid request";
  const field = issue.path.map(String).join(".") || "request";
  return `${field}: ${issue.message}`;
}

function validator<T>(schema: z.ZodType<T>) {
  return (value: unknown): ValidationResult<T> => {
    const result = schema.safeParse(value);
    return result.success ? { ok: true, value: result.data } : { ok: false, error: formatZodError(result.error) };
  };
}

export type V1Context<E extends Endpoint, S> = EndpointParsedInput<E> & {
  session: S;
  req: Request;
  requestId: string;
  log: RequestLogger;
  /** Registers a change to the JSON response once it is built (e.g. a session cookie). */
  onResponse: (mutate: (response: NextResponse) => void) => void;
};

/**
 * What a handler may return: the contract's input shape, where any string may
 * also be a `Date` (responses are JSON-serialized, so dates become ISO-8601).
 */
export type Serializable<T> = T extends string
  ? T | Date
  : T extends readonly (infer U)[]
    ? readonly Serializable<U>[]
    : T extends object
      ? { [K in keyof T]: Serializable<T[K]> }
      : T;

type V1Handler<E extends Endpoint, S> = (
  ctx: V1Context<E, S>,
) => Promise<Serializable<EndpointResult<E>>> | Serializable<EndpointResult<E>>;

/** JSON round-trip (dates to ISO strings, undefined dropped), as the wire would do. */
function toJsonValue(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function handlerConfig(endpoint: Endpoint) {
  const query = endpoint.query ? validator(endpoint.query) : null;
  return {
    params: endpoint.params ? validator(endpoint.params) : undefined,
    query: query ? (params: URLSearchParams) => query(Object.fromEntries(params)) : undefined,
    body: endpoint.body ? validator(endpoint.body) : undefined,
  };
}

const KNOWN_CAPABILITIES = new Set<string>(Object.values(CAPABILITIES));

type RawContext = {
  req: Request;
  session: Session | null;
  params: unknown;
  query: unknown;
  body: unknown;
  requestId: string;
  log: RequestLogger;
};

/** Platform handler for the endpoint's auth mode: public, any user, or a capability. */
function platformHandler(endpoint: Endpoint, run: (ctx: RawContext) => Promise<Response>) {
  const config = handlerConfig(endpoint) as never;
  if (endpoint.auth === "public") return createPublicHandler(config, run as never);
  if (endpoint.capability) {
    if (!KNOWN_CAPABILITIES.has(endpoint.capability)) {
      throw new Error(`Unknown capability "${endpoint.capability}" on endpoint ${endpoint.id}`);
    }
    return createCapabilityHandler(endpoint.capability as Capability, config, run as never);
  }
  return createHandler(config, run as never);
}

type ResponseMutator = (response: NextResponse) => void;

function handlerInput(endpoint: Endpoint, ctx: RawContext, mutators: ResponseMutator[] = []) {
  return {
    params: endpoint.params ? ctx.params : undefined,
    query: endpoint.query ? ctx.query : undefined,
    body: endpoint.body ? ctx.body : undefined,
    session: ctx.session,
    req: ctx.req,
    requestId: ctx.requestId,
    log: ctx.log,
    onResponse: (mutate: ResponseMutator) => mutators.push(mutate),
  } as never;
}

/** Builds a route handler for `endpoint`. `user` endpoints receive a non-null session. */
export function defineV1Route<E extends Endpoint & { auth: "user" }>(endpoint: E, handler: V1Handler<E, Session>): ReturnType<typeof createHandler>;
export function defineV1Route<E extends Endpoint & { auth: "public" }>(endpoint: E, handler: V1Handler<E, null>): ReturnType<typeof createHandler>;
export function defineV1Route(endpoint: Endpoint, handler: (ctx: never) => unknown) {
  return platformHandler(endpoint, async (ctx) => {
    const mutators: ResponseMutator[] = [];
    const result = await handler(handlerInput(endpoint, ctx, mutators));
    const parsed = endpoint.response.safeParse(toJsonValue(result));
    if (!parsed.success) {
      // A server bug: log where the result broke the contract (paths and
      // codes only, never values), then fail with a 500.
      ctx.log.error("contract.response_mismatch", {
        endpoint: endpoint.id,
        issues: parsed.error.issues.slice(0, 5).map((issue) => `${issue.path.join(".")}:${issue.code}`),
      });
      throw new ApiError(500, "Internal server error");
    }
    const response = NextResponse.json(parsed.data, { status: endpoint.successStatus ?? 200 });
    // Per-user data must never be stored by shared caches.
    if (endpoint.auth === "user") response.headers.set("Cache-Control", "private, no-store");
    for (const mutate of mutators) mutate(response);
    return response;
  });
}

type V1FileHandler<E extends Endpoint, S> = (ctx: V1Context<E, S>) => Promise<Response> | Response;

/**
 * Builds a route handler for a `responseKind: "file"` endpoint (downloads,
 * audio, CSV). Input is validated like {@link defineV1Route}; the handler
 * returns the `Response` itself.
 */
export function defineV1FileRoute<E extends Endpoint & { auth: "user"; responseKind: "file" }>(endpoint: E, handler: V1FileHandler<E, Session>): ReturnType<typeof createHandler>;
export function defineV1FileRoute<E extends Endpoint & { auth: "public"; responseKind: "file" }>(endpoint: E, handler: V1FileHandler<E, null>): ReturnType<typeof createHandler>;
export function defineV1FileRoute(endpoint: Endpoint, handler: (ctx: never) => Promise<Response> | Response) {
  return platformHandler(endpoint, async (ctx) => {
    const response = await handler(handlerInput(endpoint, ctx));
    if (endpoint.auth !== "user") return response;
    const directives = (response.headers.get("Cache-Control") ?? "")
      .toLowerCase()
      .split(",")
      .map((directive) => directive.trim());
    if (!directives.includes("public") && (directives.includes("private") || directives.includes("no-store"))) return response;
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "private, no-store");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  });
}
