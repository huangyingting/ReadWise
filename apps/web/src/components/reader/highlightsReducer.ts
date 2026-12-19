/**
 * highlightsReducer — reader highlights state store (REF-030).
 *
 * Pure reducer extracted from ReaderHighlightsProvider.  Handles optimistic
 * CRUD mutations — add, replace optimistic with real, revert optimistic on
 * failure, update a field patch, and remove — plus the initial load.
 *
 * No React or browser dependencies: fully unit-testable in Node.
 */

import type { Highlight } from "@/components/reader/ReaderHighlightsProvider";

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export type HighlightAction =
  | { type: "SET"; highlights: Highlight[] }
  | { type: "ADD_OPTIMISTIC"; optimistic: Highlight }
  | { type: "REPLACE_OPTIMISTIC"; tempId: string; real: Highlight }
  | { type: "REVERT_OPTIMISTIC"; tempId: string }
  | { type: "UPDATE"; id: string; patch: Partial<Highlight> }
  | { type: "REMOVE"; id: string };

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

function sortByOffset(highlights: Highlight[]): Highlight[] {
  return [...highlights].sort((a, b) => a.startOffset - b.startOffset);
}

function highlightIdMatches(highlight: Highlight, id: string): boolean {
  return highlight.id === id;
}

export function highlightsReducer(
  state: Highlight[],
  action: HighlightAction,
): Highlight[] {
  switch (action.type) {
    case "SET":
      return action.highlights;
    case "ADD_OPTIMISTIC":
      return sortByOffset([...state, action.optimistic]);
    case "REPLACE_OPTIMISTIC":
      return sortByOffset(
        state.map((h) => (highlightIdMatches(h, action.tempId) ? action.real : h)),
      );
    case "REVERT_OPTIMISTIC":
      return state.filter((h) => !highlightIdMatches(h, action.tempId));
    case "UPDATE":
      return state.map((h) =>
        highlightIdMatches(h, action.id) ? { ...h, ...action.patch } : h,
      );
    case "REMOVE":
      return state.filter((h) => !highlightIdMatches(h, action.id));
    default:
      return state;
  }
}
