/**
 * Shared IANA timezone helpers.
 *
 * The validator itself stays in the offline registry because offline payload
 * guards need a client-safe implementation.
 */

import { isValidTimezoneString } from "@/lib/offline/registry";

export { isValidTimezoneString };

export const MAX_TIMEZONE_CHARS = 100;
export const DEFAULT_TIMEZONE = "UTC";

export function resolveTimezone(
  requestTimezone?: string | null,
  profileTimezone?: string | null,
): string {
  if (isValidTimezoneString(requestTimezone)) return requestTimezone;
  if (isValidTimezoneString(profileTimezone)) return profileTimezone;
  return DEFAULT_TIMEZONE;
}
