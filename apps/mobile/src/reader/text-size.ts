/**
 * Reader text size: a few steps the learner picks, scaled by the phone's
 * system font size so the article follows the accessibility setting like the
 * rest of the app.
 */

export const TEXT_SIZES = ["small", "default", "large", "largest"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

export const TEXT_SIZE_LABELS: Record<TextSize, string> = {
  small: "Small",
  default: "Default",
  large: "Large",
  largest: "Largest",
};

const STEP: Record<TextSize, number> = { small: 0.875, default: 1, large: 1.15, largest: 1.3 };

/** Article text size at the default step and a 100% system font size. */
export const BASE_READER_FONT_PX = 18;
/** Cap on the system scale so the largest settings stay readable on a phone. */
const MAX_SYSTEM_SCALE = 2;

export function isTextSize(value: unknown): value is TextSize {
  return typeof value === "string" && (TEXT_SIZES as readonly string[]).includes(value);
}

/** The article's CSS font size in px for a step and the system font scale. */
export function readerFontPx(size: TextSize, systemFontScale: number): number {
  const scale = Number.isFinite(systemFontScale) && systemFontScale > 0 ? Math.min(systemFontScale, MAX_SYSTEM_SCALE) : 1;
  return Math.round(BASE_READER_FONT_PX * scale * STEP[size]);
}

/** The injected call that resizes the open article in place. */
export function fontSizeScript(px: number): string {
  return `window.__rwSetFontSize && window.__rwSetFontSize(${Math.round(px)}); true;`;
}
