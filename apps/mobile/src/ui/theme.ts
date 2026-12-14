/**
 * Mobile design tokens. Values mirror the web Studio tokens in
 * `src/app/tokens.css` (palette, spacing scale, radii, reading modes) so both
 * clients share one visual language. Screens use these tokens and the
 * primitives in `./primitives`, never raw colours or sizes.
 */
import { useColorScheme } from "react-native";

export type Palette = {
  scheme: "light" | "dark";
  bg: string;
  bgSubtle: string;
  surface: string;
  surfaceRaised: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  textInverted: string;
  primary: string;
  primaryPressed: string;
  primaryText: string;
  /** Text on a `primary` fill. */
  onPrimary: string;
  success: string;
  successBg: string;
  warning: string;
  warningBg: string;
  danger: string;
  dangerBg: string;
};

/** Highlight colours (the server's `yellow | green | blue | pink`). */
export const HIGHLIGHT_COLORS = ["yellow", "green", "blue", "pink"] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export type ReaderPalette = {
  scheme: "light" | "dark";
  background: string;
  text: string;
  textStrong: string;
  textMuted: string;
  border: string;
  link: string;
  /** Highlight fills (web `--hl-*`), readable under reader text. */
  highlight: Record<HighlightColor, string>;
};

export const palettes: Record<"light" | "dark", Palette> = {
  light: {
    scheme: "light",
    bg: "#f8fafc",
    bgSubtle: "#f1f5f9",
    surface: "#ffffff",
    surfaceRaised: "#ffffff",
    border: "#e2e8f0",
    borderStrong: "#cbd5e1",
    text: "#0f172a",
    textMuted: "#475569",
    textSubtle: "#64748b",
    textInverted: "#f8fafc",
    primary: "#4f46e5",
    primaryPressed: "#4338ca",
    primaryText: "#4f46e5",
    onPrimary: "#ffffff",
    success: "#047857",
    successBg: "#f0fdf4",
    warning: "#b45309",
    warningBg: "#fffbeb",
    danger: "#dc2626",
    dangerBg: "#fef2f2",
  },
  dark: {
    scheme: "dark",
    bg: "#0b1020",
    bgSubtle: "#070a14",
    surface: "#131a2b",
    surfaceRaised: "#1b2436",
    border: "#283449",
    borderStrong: "#3a4862",
    text: "#e6e9f0",
    textMuted: "#a3adc2",
    textSubtle: "#7d899e",
    textInverted: "#0b1020",
    primary: "#4f46e5",
    primaryPressed: "#6366f1",
    primaryText: "#a5b4fc",
    onPrimary: "#ffffff",
    success: "#34d399",
    successBg: "#053b2c",
    warning: "#fbbf24",
    warningBg: "#3a2606",
    danger: "#f87171",
    dangerBg: "#3f1018",
  },
};

export const readerPalettes: Record<"light" | "dark", ReaderPalette> = {
  light: {
    scheme: "light",
    background: "#ffffff",
    text: "#0f172a",
    textStrong: "#0f172a",
    textMuted: "#475569",
    border: "#e2e8f0",
    link: "#4f46e5",
    highlight: { yellow: "#fde68a", green: "#bbf7d0", blue: "#bfdbfe", pink: "#fbcfe8" },
  },
  dark: {
    scheme: "dark",
    background: "#131a2b",
    text: "#e6e9f0",
    textStrong: "#e6e9f0",
    textMuted: "#a3adc2",
    border: "#283449",
    link: "#a5b4fc",
    highlight: { yellow: "#6b5510", green: "#1f5135", blue: "#1e3a5f", pink: "#5b2740" },
  },
};

/** 4-pt spacing scale (web `--space-1` … `--space-10`). */
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 7: 32, 8: 40, 9: 48, 10: 64 } as const;

export const radius = { sm: 6, md: 10, lg: 14, pill: 999 } as const;

/** Type scale (web `--text-*`, 1rem = 16). */
export const type = {
  xs: 11,
  sm: 14,
  base: 16,
  lg: 19,
  xl: 23,
  "2xl": 28,
  "3xl": 33,
} as const;

export type Theme = { palette: Palette; reader: ReaderPalette };

export function themeFor(scheme: string | null | undefined): Theme {
  const key = scheme === "dark" ? "dark" : "light";
  return { palette: palettes[key], reader: readerPalettes[key] };
}

export function useTheme(): Theme {
  return themeFor(useColorScheme());
}
