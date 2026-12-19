"use client";

/**
 * AddToFlashcardsButton — turns one of the learner's highlights into a
 * spaced-repetition flashcard (the passage is the front, the note the back).
 * Converting the same passage again keeps the existing card and its schedule.
 */

import { useState } from "react";
import { Check, Layers } from "lucide-react";
import { useMutation } from "@/hooks/useMutation";
import { Button } from "@/components/ui";
import { addHighlightToFlashcards } from "@/lib/learning/review-asset-actions";

const FLASHCARD_ERROR_MESSAGE = "Couldn't add this to your flashcards — please try again.";

export default function AddToFlashcardsButton({ highlightId }: { highlightId: string }) {
  const [result, setResult] = useState<"created" | "existing" | null>(null);
  const { busy, error, run } = useMutation(FLASHCARD_ERROR_MESSAGE);

  async function handleAdd() {
    await run(() => addHighlightToFlashcards(highlightId), {
      onSuccess: ({ created }) => setResult(created ? "created" : "existing"),
    });
  }

  if (result) {
    return (
      <p role="status" className="m-0 inline-flex items-center gap-[var(--space-1)] text-[length:var(--text-sm)] text-success-text">
        <Check size={14} aria-hidden />
        {result === "created" ? "Added to your flashcards" : "Already in your flashcards"}
      </p>
    );
  }

  return (
    <div className="flex flex-col items-start gap-[var(--space-1)]">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => void handleAdd()}
        disabled={busy}
        leadingIcon={<Layers size={14} aria-hidden />}
        className="text-text-muted hover:text-text"
      >
        {busy ? "Adding…" : "Add to flashcards"}
      </Button>
      {error ? (
        <p role="alert" className="m-0 text-[length:var(--text-sm)] text-danger-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}
