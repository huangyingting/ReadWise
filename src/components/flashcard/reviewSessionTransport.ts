import { ApiError, endpoints } from "@readwise/contracts";
import { api } from "@/lib/api-v1/web-client";
import type { DueCard, ReviewMode } from "./types";
import type { Grade } from "@/lib/learning/srs";

export interface LoadedReviewCards {
  cards: DueCard[];
  dueCount: number;
}

export interface GradedReviewCard {
  dueAt: string | null;
  dueCount: number;
}

export async function fetchReviewCards(
  mode: ReviewMode,
  signal?: AbortSignal,
): Promise<LoadedReviewCards> {
  if (mode === "flashcard") {
    return api.call(endpoints.getFlashcards, {}, { signal });
  }

  const { items } = await api.call(endpoints.getClozeCards, {}, { signal });
  return { cards: items, dueCount: items.length };
}

export async function submitReviewGrade(
  savedWordId: string,
  grade: Grade,
  signal?: AbortSignal,
): Promise<GradedReviewCard | null> {
  try {
    return await api.call(
      endpoints.gradeFlashcard,
      { params: { id: savedWordId }, body: { grade } },
      { signal },
    );
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}
