/**
 * Word frequency tier lookup (US-123).
 *
 * SERVER-ONLY: This module imports `@/lib/lexical/data/word-frequency-data` (~29 KB) and
 * MUST NOT be pulled into client bundles. Use `@/lib/profile/option-registries` for
 * client-safe tier metadata (`FrequencyTier`, `TIER_LABELS`, `TIER_VARIANTS`).
 * Frequency tiers for user-facing UI are provided via API responses.
 *
 * Tiers (ordered highest→lowest frequency):
 *   "top1k"    — top 1,000 most frequent English words (essential vocabulary)
 *   "top5k"    — top 5,000 most frequent English words (everyday vocabulary)
 *   "academic" — Oxford Academic Word List words not already in top 5k
 *   null       — not in the frequency data (specialized / rare)
 */

import { normalizeCandidates } from "@/lib/lexical/normalize";
import { WORD_FREQUENCY } from "@/lib/lexical/data/word-frequency-data";
import {
  type FrequencyTier,
  TIER_LABELS,
  TIER_VARIANTS,
} from "@/lib/profile/option-registries";

export type { FrequencyTier };
export { TIER_LABELS, TIER_VARIANTS };

/**
 * Returns the frequency tier for a word (or null when not in the list).
 *
 * Normalizes the raw input via `normalizeCandidates` so inflected forms
 * (e.g. "running" → "run", "studies" → "study") resolve to their base form.
 * Matching is case-insensitive.
 */
export function frequencyTier(raw: string): FrequencyTier | null {
  if (!raw || !raw.trim()) return null;
  const candidates = normalizeCandidates(raw);
  // normalizeCandidates already returns lower-case forms
  for (const candidate of candidates) {
    const tier = frequencyTierForCandidate(candidate);
    if (tier) return tier;
  }
  return null;
}

function frequencyTierForCandidate(candidate: string): FrequencyTier | null {
  const tier = WORD_FREQUENCY[candidate] as FrequencyTier | undefined;
  return tier || null;
}
