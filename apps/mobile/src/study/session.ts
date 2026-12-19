/**
 * Flashcard review session state, kept pure so the screen stays thin.
 * Grading advances immediately (optimistic); the server write happens beside it.
 */
import type { Flashcard, FlashcardGrade } from "@readwise/contracts";

export type ReviewState = {
  cards: Flashcard[];
  index: number;
  revealed: boolean;
  counts: Record<FlashcardGrade, number>;
};

export function startReview(cards: Flashcard[]): ReviewState {
  return { cards, index: 0, revealed: false, counts: { again: 0, hard: 0, good: 0, easy: 0 } };
}

export function reveal(state: ReviewState): ReviewState {
  return { ...state, revealed: true };
}

export function grade(state: ReviewState, value: FlashcardGrade): ReviewState {
  return {
    ...state,
    index: state.index + 1,
    revealed: false,
    counts: { ...state.counts, [value]: state.counts[value] + 1 },
  };
}

export function currentCard(state: ReviewState): Flashcard | null {
  return state.cards[state.index] ?? null;
}

export function isFinished(state: ReviewState): boolean {
  return state.index >= state.cards.length;
}
