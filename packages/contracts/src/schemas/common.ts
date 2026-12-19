import { z } from "zod";

/** ISO-8601 timestamp string (e.g. `2026-12-13T09:30:00.000Z`). */
export const IsoDateTime = z.iso.datetime({ offset: true });

/** Opaque pagination cursor. Clients pass back `nextCursor` unchanged. */
export const Cursor = z.string().min(1).max(64);

/** One page of a collection. `nextCursor` is null on the last page. */
export function page<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    nextCursor: z.string().nullable(),
  });
}

/** Acknowledgement for commands with nothing else to return. */
export const Ok = z.object({ ok: z.literal(true) });

/** Error body for every non-2xx response. */
export const ErrorBody = z.object({
  error: z.string(),
  requestId: z.string().optional(),
  /** Machine-readable reason for outcomes a client branches on (e.g. `stale`). */
  code: z.string().optional(),
  /** Non-sensitive structured context for `code` (ids, enums, counts). */
  details: z.record(z.string(), z.unknown()).optional(),
});
export type ErrorBody = z.infer<typeof ErrorBody>;

export const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
export const Level = z.enum(CEFR_LEVELS);
export type Level = z.infer<typeof Level>;

export function isCefrLevel(value: unknown): value is Level {
  return Level.safeParse(value).success;
}

/** Narrows an untyped value (e.g. a form or URL value) to one of `values`. */
export function isOneOf<const T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (values as readonly string[]).includes(value);
}

function isIanaTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** IANA timezone name, e.g. `Europe/Berlin`. */
export const Timezone = z.string().max(64).refine(isIanaTimezone, "must be a valid IANA timezone");

/** Calendar date, `YYYY-MM-DD`. */
function isCalendarDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export const LocalDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be a YYYY-MM-DD date")
  .refine(isCalendarDate, "must be a real calendar date");

/** Path param for a resource id. */
export const IdParams = z.object({ id: z.string().min(1).max(200) });

/** Marker response for `responseKind: "file"` endpoints (downloads, audio, CSV). */
export const FileBody = z.unknown().meta({ description: "File or media body (not JSON)." });

/** Reading levels an article can be read at: adapted CEFR variants or the original text. */
export const READING_LEVEL_KEYS = ["A2", "B1", "B2", "C1", "original"] as const;
export const ReadingLevelKey = z.enum(READING_LEVEL_KEYS);
export type ReadingLevelKey = z.infer<typeof ReadingLevelKey>;

/** `?level=` selector for level-scoped reader data (absent = the original text). */
export const LevelQuery = z.object({ level: ReadingLevelKey.default("original") });

/** AI-backed responses report whether the deterministic fallback was used, and why. */
export const AiFallbackFields = {
  fallback: z.boolean(),
  /** Machine-readable reason code when `fallback` is true (open-ended). */
  fallbackReason: z.string().optional(),
};

/** Optional device timezone and local date attached to learner activity. */
export const LocalTimeFields = {
  timezone: Timezone.nullish(),
  localDate: LocalDate.nullish(),
};

/**
 * Lenient integer query parameter: missing or non-numeric values fall back,
 * out-of-range values clamp (so stale links never fail).
 */
export function clampedIntQuery(min: number, max: number, fallback: number) {
  return z
    .union([z.string(), z.number()])
    .optional()
    .transform((raw) => {
      const value = raw === undefined || raw === "" ? Number.NaN : Math.trunc(Number(raw));
      return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
    });
}
