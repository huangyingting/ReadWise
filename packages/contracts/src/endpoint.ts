/**
 * Endpoint definitions for the ReadWise /api/v1 contract.
 *
 * An endpoint is plain data: method, path (OpenAPI-style `{param}` segments),
 * auth requirement, and zod schemas for params, query, body, and response.
 * The server validates input and output against it, clients build requests and
 * parse responses with it, and the OpenAPI document is generated from it.
 */
import type { z } from "zod";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** `public` endpoints need no credentials; `user` endpoints need a session or device token. */
export type EndpointAuth = "public" | "user";

export type Endpoint = {
  /** Stable operation id (used by OpenAPI and for logging). */
  id: string;
  method: HttpMethod;
  /** Path with `{name}` placeholders, e.g. `/api/v1/articles/{id}`. */
  path: string;
  auth: EndpointAuth;
  /**
   * Capability the caller must hold (`user` endpoints only), e.g.
   * `articles.manage`. The server enforces it; clients may use it to hide UI.
   */
  capability?: string;
  /**
   * `json` (default): the body is the `response` schema. `file`: the body is a
   * download or media stream; `response` is {@link FileBody} and clients read
   * it with `download()` instead of `call()`.
   */
  responseKind?: "json" | "file";
  /** HTTP status of a successful JSON response (default 200; 201 creations; 202 queued work). */
  successStatus?: 200 | 201 | 202;
  summary: string;
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
  response: z.ZodType;
};

/** Identity helper that keeps the literal endpoint type for inference. */
export function defineEndpoint<const E extends Endpoint>(endpoint: E): E {
  return endpoint;
}

/** Required when the schema has a required field; optional when every field is optional. */
type Part<Key extends string, S> = S extends z.ZodType
  ? Record<never, never> extends z.input<S>
    ? { [K in Key]?: z.input<S> }
    : { [K in Key]: z.input<S> }
  : { [K in Key]?: never };

/** What a caller passes: `{ params?, query?, body? }`, required where the schema requires it. */
export type EndpointInput<E extends Endpoint> = Part<"params", E["params"]> &
  Part<"query", E["query"]> &
  Part<"body", E["body"]>;

/** Parsed (server-side) input. */
export type EndpointParsedInput<E extends Endpoint> = {
  params: E["params"] extends z.ZodType ? z.output<E["params"]> : undefined;
  query: E["query"] extends z.ZodType ? z.output<E["query"]> : undefined;
  body: E["body"] extends z.ZodType ? z.output<E["body"]> : undefined;
};

/** The response a client receives. */
export type EndpointOutput<E extends Endpoint> = z.output<E["response"]>;

/** The response a handler returns (before the contract parses it). */
export type EndpointResult<E extends Endpoint> = z.input<E["response"]>;

/** Path placeholder names, e.g. `["id"]` for `/api/v1/articles/{id}`. */
export function pathParamNames(path: string): string[] {
  return [...path.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? "");
}
