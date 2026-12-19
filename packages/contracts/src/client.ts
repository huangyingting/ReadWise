/**
 * Typed fetch client for the ReadWise /api/v1 contract.
 *
 * Works in browsers, React Native, and Node: it only needs `fetch`. Requests
 * are built from the endpoint definition and responses are parsed through the
 * endpoint's response schema, so callers always receive contract-shaped data.
 */
import type { Endpoint, EndpointInput, EndpointOutput } from "./endpoint.ts";
import { ErrorBody } from "./schemas/common.ts";
import { CLIENT_HEADER } from "./support.ts";

export type ApiClientOptions = {
  /** Server origin, e.g. `https://readwise.example`; empty string for same-origin web calls. */
  baseUrl: string;
  /** Bearer token for native clients; omit on the web (the session cookie is sent). */
  getToken?: () => string | null | Promise<string | null>;
  fetch?: typeof fetch;
  /** Called on 401 so the app can drop a stale token and return to sign-in. */
  onUnauthorized?: () => void;
  /** Sent as the `x-readwise-client` header, e.g. `android/1.0.4` (see `formatClientTag`). */
  clientTag?: string;
};

/** A non-2xx response (or a response that does not match the contract). */
export class ApiError extends Error {
  readonly status: number;
  readonly requestId: string | undefined;
  /** The server's machine-readable reason, when it sent one. */
  readonly code: string | undefined;
  readonly details: Record<string, unknown> | undefined;

  constructor(
    status: number,
    message: string,
    requestId?: string,
    extra: { code?: string; details?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.requestId = requestId;
    this.code = extra.code;
    this.details = extra.details;
  }
}

type RequestParts = { params?: unknown; query?: unknown; body?: unknown };

/** Per-call transport options. */
export type CallOptions = {
  signal?: AbortSignal;
  /** Lets the request outlive the page (web unload-safe sends). */
  keepalive?: boolean;
  /**
   * Per-call timeout hint, forwarded to a custom `fetch` (the web client's
   * timed fetch honours it; plain `fetch` ignores it).
   */
  timeoutMs?: number;
};

/** Substitutes `{name}` path segments (URL-encoded) and appends defined query values. */
export function buildUrl(endpoint: Endpoint, input: RequestParts, baseUrl = ""): string {
  const params = (input.params ?? {}) as Record<string, unknown>;
  const path = endpoint.path.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined || value === null || value === "") {
      throw new Error(`Missing path parameter "${name}" for ${endpoint.id}`);
    }
    return encodeURIComponent(String(value));
  });
  // Built by hand rather than with URLSearchParams, whose React Native
  // implementation is incomplete.
  const qs = Object.entries((input.query ?? {}) as Record<string, unknown>)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join("&");
  return `${baseUrl.replace(/\/$/, "")}${path}${qs ? `?${qs}` : ""}`;
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function createApiClient(options: ApiClientOptions) {
  const doFetch = options.fetch ?? fetch;

  async function send(endpoint: Endpoint, parts: RequestParts, callOptions: CallOptions): Promise<Response> {
    const headers: Record<string, string> = { Accept: endpoint.responseKind === "file" ? "*/*" : "application/json" };
    const token = options.getToken ? await options.getToken() : null;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (options.clientTag) headers[CLIENT_HEADER] = options.clientTag;
    // Endpoints that declare a body always receive one, so an all-optional body
    // can be omitted by callers without tripping server-side JSON parsing.
    const body = endpoint.body ? (parts.body ?? {}) : undefined;
    if (body !== undefined) headers["Content-Type"] = "application/json";

    const response = await doFetch(buildUrl(endpoint, parts, options.baseUrl), {
      method: endpoint.method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: token ? "omit" : "same-origin",
      signal: callOptions.signal,
      keepalive: callOptions.keepalive,
      ...(callOptions.timeoutMs !== undefined ? { timeoutMs: callOptions.timeoutMs } : {}),
    } as RequestInit);
    if (!response.ok) {
      const payload = await readJson(response);
      if (response.status === 401) options.onUnauthorized?.();
      const error = ErrorBody.safeParse(payload);
      throw new ApiError(
        response.status,
        error.success ? error.data.error : `Request failed (HTTP ${response.status})`,
        error.success ? error.data.requestId : undefined,
        error.success ? { code: error.data.code, details: error.data.details } : {},
      );
    }
    return response;
  }

  /** JSON endpoints: the response parsed through the endpoint's contract. */
  async function call<E extends Endpoint>(
    endpoint: E,
    input: EndpointInput<E>,
    callOptions: CallOptions = {},
  ): Promise<EndpointOutput<E>> {
    const response = await send(endpoint, input as RequestParts, callOptions);
    const parsed = endpoint.response.safeParse(await readJson(response));
    if (!parsed.success) {
      throw new ApiError(response.status, `Unexpected response from ${endpoint.id}`);
    }
    return parsed.data as EndpointOutput<E>;
  }

  /** `file` endpoints: the raw successful response (read it as a blob, text, or stream). */
  function download<E extends Endpoint>(
    endpoint: E,
    input: EndpointInput<E>,
    callOptions: CallOptions = {},
  ): Promise<Response> {
    return send(endpoint, input as RequestParts, callOptions);
  }

  return { call, download };
}

export type ApiClient = ReturnType<typeof createApiClient>;
