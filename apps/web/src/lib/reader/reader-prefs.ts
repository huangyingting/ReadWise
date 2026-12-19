/**
 * Reader preferences module (M5) — the single source of truth for reading
 * mode (light | sepia | dark) and font scale (5 steps).
 *
 * Mirrors the pattern of `src/lib/ui/theme.ts`:
 *  - SSR-safe (guards `window`/`document`)
 *  - React-free
 *  - Mirrored by the root-layout no-flash inline bootstrap, which reads
 *    `localStorage["readwise:reader-prefs"]` and sets `data-reading-mode` +
 *    `--reading-font-scale` as soon as `#reader-root` is inserted.
 *
 * Reading mode is READER-SCOPED and INDEPENDENT of the global app theme.
 * It only affects the `data-reading-mode` attribute on the reader root
 * element (never touches `<html>`'s `data-theme`).
 *
 * First-visit default: resolved global app theme (dark-app → dark reader,
 * light-app → light reader; never sepia by default).
 */

import { getActiveTheme } from "@/lib/ui/theme";
import { STORAGE_KEYS } from "@/lib/ui/storage-keys";
import {
  DEFAULT_PARADEE_VOICE,
  isParadeeEnglishVoice,
  type ParadeeEnglishVoice,
} from "@/lib/ondevice-tts/voices";

export type ReadingMode = "light" | "sepia" | "dark";
export type ReadingFont = "serif" | "sans" | "dyslexic";
export type ReadingSpacing = "normal" | "comfortable" | "spacious";
/** Narration source: on-device Paradee synthesis or stored cloud (Azure) audio. */
export type NarrationEngine = "device" | "cloud";
/** Playback speeds offered by the mini-player and the default-speed setting. */
export const NARRATION_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5] as const;
export type NarrationSpeed = (typeof NARRATION_SPEEDS)[number];

export interface ReaderPrefs {
  mode: ReadingMode;
  fontScale: number;
  fontFamily: ReadingFont;
  lineSpacing: ReadingSpacing;
  narration: NarrationEngine;
  /** On-device (Paradee) voice. */
  narrationVoice: ParadeeEnglishVoice;
  /** Playback speed applied when narration loads. */
  narrationSpeed: NarrationSpeed;
}

/** Ordered font-scale steps (5 steps per Saul's spec). */
export const FONT_SCALE_STEPS = [0.9, 1.0, 1.15, 1.3, 1.45] as const;
export const DEFAULT_FONT_SCALE = 1.0;
export const READER_PREFS_KEY = STORAGE_KEYS.READER_PREFS;

const DEFAULT_FONT_SCALE_INDEX = 1;
const DEFAULT_READING_FONT: ReadingFont = "serif";
const DEFAULT_READING_SPACING: ReadingSpacing = "normal";
export const DEFAULT_NARRATION_ENGINE: NarrationEngine = "device";
export const DEFAULT_NARRATION_VOICE: ParadeeEnglishVoice = DEFAULT_PARADEE_VOICE;
export const DEFAULT_NARRATION_SPEED: NarrationSpeed = 1;
const NARRATION_ENGINES: readonly NarrationEngine[] = ["device", "cloud"];
const READING_MODES: readonly ReadingMode[] = ["light", "sepia", "dark"];
const READING_FONTS: readonly ReadingFont[] = ["serif", "sans", "dyslexic"];
const READING_SPACINGS: readonly ReadingSpacing[] = ["normal", "comfortable", "spacious"];
const FONT_SCALE_LABELS = new Map<number, string>([
  [0.9, "Small"],
  [1.0, "Default"],
  [1.15, "Large"],
  [1.3, "Extra large"],
  [1.45, "Huge"],
]);

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function isReadingMode(value: unknown): value is ReadingMode {
  return (
    typeof value === "string" &&
    (READING_MODES as readonly string[]).includes(value)
  );
}

function isReadingFont(value: unknown): value is ReadingFont {
  return (
    typeof value === "string" &&
    (READING_FONTS as readonly string[]).includes(value)
  );
}

function isReadingSpacing(value: unknown): value is ReadingSpacing {
  return (
    typeof value === "string" &&
    (READING_SPACINGS as readonly string[]).includes(value)
  );
}

function isNarrationEngine(value: unknown): value is NarrationEngine {
  return (
    typeof value === "string" &&
    (NARRATION_ENGINES as readonly string[]).includes(value)
  );
}

function isNarrationSpeed(value: unknown): value is NarrationSpeed {
  return (
    typeof value === "number" &&
    (NARRATION_SPEEDS as readonly number[]).includes(value)
  );
}

function isFontScale(value: unknown): value is number {
  return (
    typeof value === "number" &&
    (FONT_SCALE_STEPS as readonly number[]).includes(value)
  );
}

/** Read stored prefs from localStorage; returns null if absent/invalid. */
export function getStoredReaderPrefs(): ReaderPrefs | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(READER_PREFS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!isObjectRecord(parsed)) return null;
    if (!isReadingMode(parsed.mode) || !isFontScale(parsed.fontScale)) return null;
    return {
      mode: parsed.mode,
      fontScale: parsed.fontScale,
      fontFamily: isReadingFont(parsed.fontFamily)
        ? parsed.fontFamily
        : DEFAULT_READING_FONT,
      lineSpacing: isReadingSpacing(parsed.lineSpacing)
        ? parsed.lineSpacing
        : DEFAULT_READING_SPACING,
      narration: isNarrationEngine(parsed.narration)
        ? parsed.narration
        : DEFAULT_NARRATION_ENGINE,
      narrationVoice:
        typeof parsed.narrationVoice === "string" && isParadeeEnglishVoice(parsed.narrationVoice)
          ? parsed.narrationVoice
          : DEFAULT_NARRATION_VOICE,
      narrationSpeed: isNarrationSpeed(parsed.narrationSpeed)
        ? parsed.narrationSpeed
        : DEFAULT_NARRATION_SPEED,
    };
  } catch {
    return null;
  }
}

/**
 * The effective reader prefs — stored value or sensible defaults.
 * Default mode = resolved global app theme (never sepia by default).
 */
export function getReaderPrefs(): ReaderPrefs {
  const stored = getStoredReaderPrefs();
  if (stored) return stored;
  const resolvedTheme = getActiveTheme(); // "light" | "dark"
  return {
    mode: resolvedTheme,
    fontScale: DEFAULT_FONT_SCALE,
    fontFamily: DEFAULT_READING_FONT,
    lineSpacing: DEFAULT_READING_SPACING,
    narration: DEFAULT_NARRATION_ENGINE,
    narrationVoice: DEFAULT_NARRATION_VOICE,
    narrationSpeed: DEFAULT_NARRATION_SPEED,
  };
}

/**
 * Apply reading prefs to the given root element (or the reader root by id).
 * Sets `data-reading-mode`, `data-reading-font`, `data-reading-spacing`
 * attributes and `--reading-font-scale` CSS variable.
 */
export function applyReaderPrefs(
  prefs: ReaderPrefs,
  rootEl?: HTMLElement | null,
): void {
  if (typeof document === "undefined") return;
  const el =
    rootEl ?? (document.getElementById("reader-root") as HTMLElement | null);
  if (!el) return;
  el.dataset.readingMode = prefs.mode;
  el.dataset.readingFont = prefs.fontFamily;
  el.dataset.readingSpacing = prefs.lineSpacing;
  el.style.setProperty("--reading-font-scale", String(prefs.fontScale));
}

/** Persist prefs to localStorage and apply immediately. */
export function setReaderPrefs(
  prefs: ReaderPrefs,
  rootEl?: HTMLElement | null,
): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(READER_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage failures — still apply at runtime.
    }
  }
  applyReaderPrefs(prefs, rootEl);
}

/** Step font scale up/down; returns the new scale (clamped to valid steps). */
export function stepFontScale(
  current: number,
  direction: "up" | "down",
): number {
  const idx = (FONT_SCALE_STEPS as readonly number[]).indexOf(current);
  const currentIdx = idx >= 0 ? idx : DEFAULT_FONT_SCALE_INDEX;
  if (direction === "up") {
    return FONT_SCALE_STEPS[Math.min(currentIdx + 1, FONT_SCALE_STEPS.length - 1)];
  }
  return FONT_SCALE_STEPS[Math.max(currentIdx - 1, 0)];
}

/** Label for a font scale step (for aria-live announcements). */
export function fontScaleLabel(scale: number): string {
  return FONT_SCALE_LABELS.get(scale) ?? "Default";
}

/**
 * Returns the minified no-flash bootstrap script text for inline injection.
 *
 * The script reads the reader prefs from localStorage and applies them to
 * `#reader-root` as soon as the element appears. It is injected once from the
 * root layout so it also handles client-side navigation to reader pages without
 * rendering executable `<script>` tags inside React component subtrees.
 *
 * Using the `READER_PREFS_KEY` constant keeps the key byte-for-byte consistent
 * with the rest of the module. Callers inject the return value via
 * `dangerouslySetInnerHTML` inside a `<script>` tag.
 *
 * Intended for use in the root layout and for unit testing.
 */
export function buildBootstrapScript(): string {
  return `(function(){try{if(window.__readwiseReaderPrefsBootstrap)return;window.__readwiseReaderPrefsBootstrap=1;function read(){try{var raw=localStorage.getItem('${READER_PREFS_KEY}');return raw?JSON.parse(raw):null;}catch(e){return null;}}function apply(el){if(!el)return;var prefs=read();var mode=prefs&&prefs.mode?prefs.mode:(document.documentElement.dataset.theme==='dark'?'dark':'light');el.dataset.readingMode=mode;var scale=prefs&&typeof prefs.fontScale==='number'?prefs.fontScale:1;el.style.setProperty('--reading-font-scale',String(scale));var font=prefs&&prefs.fontFamily?prefs.fontFamily:'serif';el.dataset.readingFont=font;var spacing=prefs&&prefs.lineSpacing?prefs.lineSpacing:'normal';el.dataset.readingSpacing=spacing;}function applyCurrent(){var el=document.getElementById('reader-root');if(!el)return false;apply(el);return true;}window.__readwiseApplyReaderPrefs=applyCurrent;if(applyCurrent())return;if('MutationObserver'in window){var obs=new MutationObserver(function(){applyCurrent();});obs.observe(document.documentElement,{childList:true,subtree:true});}else{document.addEventListener('DOMContentLoaded',applyCurrent,{once:true});}}catch(e){}})();`;
}
