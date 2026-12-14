/**
 * Opaque pagination cursors for `/api/v1` collections. A cursor encodes the
 * position (offset or page) the underlying service understands; clients only
 * pass back `nextCursor` unchanged.
 */
import { ApiError } from "@/lib/errors/api-error";

const PREFIX = "p";

/** Encodes a non-negative integer position. */
export function encodeCursor(position: number): string {
  return `${PREFIX}${Math.max(0, Math.trunc(position)).toString(36)}`;
}

/** Decodes a cursor; an absent cursor is position `fallback`. Throws 400 for a malformed one. */
export function decodeCursor(cursor: string | undefined, fallback = 0): number {
  if (cursor === undefined) return fallback;
  const match = cursor.match(/^p([0-9a-z]{1,10})$/);
  if (!match) throw new ApiError(400, "cursor: invalid");
  return Number.parseInt(match[1] ?? "0", 36);
}

/** `nextCursor` for a page that may have more items after `nextPosition`. */
export function nextCursor(hasMore: boolean, nextPosition: number): string | null {
  return hasMore ? encodeCursor(nextPosition) : null;
}
