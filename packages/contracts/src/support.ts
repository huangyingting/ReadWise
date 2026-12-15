/**
 * Support correlation shared by the server and both clients (#1344): the
 * header that names the calling app and its version, and the short reference
 * code a user can quote for a server error.
 */
import { DEVICE_PLATFORMS } from "./schemas/auth.ts";

/** Header naming the calling app and its version, e.g. `android/1.0.4`. */
export const CLIENT_HEADER = "x-readwise-client";

export type ClientPlatform = (typeof DEVICE_PLATFORMS)[number];
export type ClientTag = { client: ClientPlatform; appVersion: string };

const CLIENT_TAG = /^([a-z]+)\/([0-9A-Za-z][0-9A-Za-z.+-]{0,31})$/;

/** Parses a {@link CLIENT_HEADER} value; anything malformed is ignored (null). */
export function parseClientTag(value: string | null | undefined): ClientTag | null {
  const match = CLIENT_TAG.exec((value ?? "").trim());
  if (!match) return null;
  const client = match[1] as ClientPlatform;
  if (!(DEVICE_PLATFORMS as readonly string[]).includes(client)) return null;
  return { client, appVersion: match[2]! };
}

export function formatClientTag(tag: ClientTag): string {
  return `${tag.client}/${tag.appVersion}`;
}

/** Characters of the request id shown to users as a reference. */
export const ERROR_REFERENCE_LENGTH = 8;

/**
 * The reference for a server error (HTTP 5xx with a request id): the start of
 * the request id, which the admin Errors page can search. Undefined for client
 * errors (4xx), which the user can act on, and for failures with no response.
 */
export function errorReference(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const { status, requestId } = error as { status?: unknown; requestId?: unknown };
  if (typeof status !== "number" || status < 500 || typeof requestId !== "string" || requestId.length === 0) return undefined;
  return requestId.slice(0, ERROR_REFERENCE_LENGTH);
}

/** Appends "(Ref: …)" to a message shown for a server error; other messages are unchanged. */
export function withErrorReference(message: string, error: unknown): string {
  const reference = errorReference(error);
  return reference ? `${message} (Ref: ${reference})` : message;
}
