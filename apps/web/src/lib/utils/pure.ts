/**
 * Small pure helpers with no DOM, `node:*`, or server-only dependencies, so
 * they are safe in the browser, Node.js, and edge runtimes.
 */

// ── Math / numeric helpers ───────────────────────────────────────────────────
const UNIT_INTERVAL_MIN = 0;
const UNIT_INTERVAL_MAX = 1;

/** Clamps a number into the inclusive 0–1 range (NaN → 0). */
export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return UNIT_INTERVAL_MIN;
  if (value < UNIT_INTERVAL_MIN) return UNIT_INTERVAL_MIN;
  if (value > UNIT_INTERVAL_MAX) return UNIT_INTERVAL_MAX;
  return value;
}

// ── String helpers ────────────────────────────────────────────────────────
/**
 * Truncates `value` to at most `max` characters. When the string is too long,
 * appends `indicator` (default `""`). The `indicator` length is included in
 * the output: `truncateStr("hello", 4, "…")` → `"hel…"`.
 *
 * Pass `indicator = "…"` to reproduce the audit-log ellipsis variant.
 */
export function truncateStr(value: string, max: number, indicator = ""): string {
  if (value.length <= max) return value;
  const end = max - indicator.length;
  return value.slice(0, end) + indicator;
}

