/**
 * Client-safe language constants for translation features.
 *
 * This module has NO server-only imports (no AI, no Prisma, no logger) so it
 * can be safely bundled for the browser by webpack. It is the single source of
 * truth for `SUPPORTED_LANGUAGES`; `src/lib/translation/index.ts` re-exports from
 * here to keep the server-side API unchanged.
 *
 * Background: `translation.ts` imports from `@/lib/ai` (which imports the
 * logger that uses `node:async_hooks`) at the module top-level. Any client
 * component that transitively imports a *value* from `translation.ts`
 * (e.g. `languageLabel`) therefore drags `node:async_hooks` into the browser
 * bundle, causing a webpack `UnhandledSchemeError`. Importing from this file
 * instead breaks that chain.
 */

import { TRANSLATION_LANGUAGES } from "@readwise/contracts";

export type SupportedLanguage = {
  code: string;
  label: string;
};

/** Target languages a reader can translate an article into (shared with native clients). */
export const SUPPORTED_LANGUAGES: SupportedLanguage[] = TRANSLATION_LANGUAGES.map((language) => ({ ...language }));

export function isSupportedLanguage(code: string): boolean {
  return findSupportedLanguage(code) !== undefined;
}

export function languageLabel(code: string): string {
  return findSupportedLanguage(code)?.label ?? code;
}

function findSupportedLanguage(code: string): SupportedLanguage | undefined {
  return SUPPORTED_LANGUAGES.find((language) => language.code === code);
}
