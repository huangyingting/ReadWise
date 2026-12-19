/**
 * Shared client-side fetch helpers (#224).
 *
 * Tiny, dependency-free wrappers around `fetch`. Most client code calls the
 * typed `/api/v1` client (`src/lib/api/web-client.ts`), which uses
 * {@link timedFetch} as its transport; {@link requestJson} serves offline-aware
 * mutations that send the offline actor header. They standardise:
 *
 *  1. An AbortController timeout (default {@link DEFAULT_TIMEOUT_MS}) so a stalled
 *     request can't hang the UI forever. The timeout composes with a
 *     caller-supplied `signal` — aborting either one aborts the request.
 *  2. Typed error extraction: a non-OK response throws an {@link ApiResponseError}
 *     carrying the HTTP `status` and the server's `{ error }` message (the shape
 *     our `api-handler` always returns), so callers get a real message to show.
 *
 * Client-safe: imports nothing from the server. Keep it that way.
 */

import { ApiError, withErrorReference } from "@readwise/contracts";

/** Default request timeout in milliseconds. */
export const DEFAULT_TIMEOUT_MS = 25_000;

/**
 * Thrown by {@link requestJson} on a non-OK HTTP response. Carries
 * the response `status` and the server-provided message (from the `{ error }`
 * body) so call sites can surface a meaningful, user-facing string.
 */
export class ApiResponseError extends Error {
  readonly status: number;
  /** The server's request id (from the `{ requestId }` body), for support references. */
  readonly requestId: string | undefined;

  constructor(status: number, message: string, requestId?: string) {
    super(message);
    this.name = "ApiResponseError";
    this.status = status;
    this.requestId = requestId;
  }
}

/**
 * Maps a caught client request error to text that is safe to render.
 * Server errors (5xx) end with "(Ref: …)", the start of the request id, which
 * the admin Errors page can search.
 *
 * API response messages come from the server's controlled error boundary and
 * may carry useful validation guidance. Arbitrary exception messages can
 * contain browser, provider, URL, or user-private details, so they never cross
 * into rendered state.
 */
export function clientErrorMessage(err: unknown, fallbackMessage: string): string {
  if (err instanceof ApiResponseError || err instanceof ApiError) {
    // A server error (5xx) also names its request, so support can find it (#1344).
    return withErrorReference(err.message.length > 0 ? err.message : fallbackMessage, err);
  }
  return fallbackMessage;
}

export interface ClientFetchOptions {
  /** Timeout in ms before the request is aborted. Defaults to {@link DEFAULT_TIMEOUT_MS}. */
  timeoutMs?: number;
  /** Caller signal — composed with the internal timeout signal. */
  signal?: AbortSignal;
  /** Forwarded to fetch for unload-safe best-effort requests. */
  keepalive?: boolean;
}

/** Build an AbortSignal that fires when the timeout elapses OR the caller aborts. */
function withTimeout(opts: ClientFetchOptions | undefined): {
  signal: AbortSignal;
  keepalive?: boolean;
  cleanup: () => void;
} {
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const external = opts?.signal;
  let onAbort: (() => void) | null = null;
  if (external) {
    if (external.aborted) {
      controller.abort();
    } else {
      onAbort = () => controller.abort();
      external.addEventListener("abort", onAbort);
    }
  }

  return {
    signal: controller.signal,
    keepalive: opts?.keepalive,
    cleanup: () => {
      clearTimeout(timeoutId);
      if (external && onAbort) external.removeEventListener("abort", onAbort);
    },
  };
}

/**
 * `fetch` with the default timeout composed onto `init.signal`, for clients
 * (such as the `/api/v1` contract client) that do their own response handling.
 */
export async function timedFetch(
  input: string | URL | Request,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const { timeoutMs, ...requestInit } = init;
  const { signal, cleanup } = withTimeout({ signal: init.signal ?? undefined, timeoutMs });
  try {
    return await fetch(input, { ...requestInit, signal });
  } finally {
    cleanup();
  }
}

/** Parse the JSON body, tolerating an empty/invalid body (returns null). */
async function safeJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** Extract the server `{ error }` message, falling back to a status-based string. */
function messageFor(status: number, body: unknown): string {
  if (body && typeof body === "object" && "error" in body) {
    const err = (body as { error?: unknown }).error;
    if (typeof err === "string" && err.length > 0) return err;
  }
  return `Request failed (HTTP ${status})`;
}

function requestIdFrom(body: unknown): string | undefined {
  const requestId = body && typeof body === "object" ? (body as { requestId?: unknown }).requestId : undefined;
  return typeof requestId === "string" ? requestId : undefined;
}

function apiResponseError(status: number, body: unknown): ApiResponseError {
  return Object.assign(new ApiResponseError(status, messageFor(status, body), requestIdFrom(body)), {
    cause: body,
  });
}

export async function requestJson<T>(
  url: string,
  init: RequestInit,
  opts?: ClientFetchOptions,
): Promise<T> {
  const { signal, keepalive, cleanup } = withTimeout(opts);
  try {
    const res = await fetch(url, { ...init, signal, keepalive });
    const body = await safeJson(res);
    if (!res.ok) {
      throw apiResponseError(res.status, body);
    }
    return body as T;
  } finally {
    cleanup();
  }
}
