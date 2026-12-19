"use client";

/**
 * TodayReflection — the optional "after reading" bonus on the Today page.
 * Once reading is complete, the learner can write one sentence about the
 * article; it is saved as the note of one of their highlights in it (via
 * POST /api/v1/today/reflection), so it shows up in Notes. It never affects
 * Today's steps or completion.
 */

import { useState, type SubmitEvent } from "react";
import Link from "next/link";
import { useMutation } from "@/hooks/useMutation";
import { Button, Card, Field, FormActions, Notice, Select, Stack, Textarea } from "@/components/ui";
import { saveTodayReflection } from "@/lib/learning/review-asset-actions";

export type ReflectionHighlight = { id: string; quote: string; note: string | null };

type TodayReflectionProps = {
  /** The prompt shown to the learner (from the Today view model). */
  prompt: string;
  /** Href of today's article in the reader. */
  articleHref: string;
  /** The learner's highlights in today's article, newest first. */
  highlights: ReflectionHighlight[];
  /** Longest note a highlight can hold. */
  maxLength: number;
};

const REFLECTION_ERROR_MESSAGE = "Couldn't save your reflection — please try again.";
const QUOTE_PREVIEW_MAX = 80;

function quotePreview(quote: string): string {
  return quote.length > QUOTE_PREVIEW_MAX ? `${quote.slice(0, QUOTE_PREVIEW_MAX - 1)}…` : quote;
}

export default function TodayReflection({ prompt, articleHref, highlights, maxLength }: TodayReflectionProps) {
  const [highlightId, setHighlightId] = useState(highlights[0]?.id ?? "");
  const [sentence, setSentence] = useState(highlights[0]?.note ?? "");
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useMutation(REFLECTION_ERROR_MESSAGE);

  function chooseHighlight(id: string) {
    setHighlightId(id);
    // Start from the highlight's existing note so saving edits it rather than losing it.
    setSentence(highlights.find((highlight) => highlight.id === id)?.note ?? "");
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(() => saveTodayReflection(highlightId, sentence), { onSuccess: () => setSaved(true) });
  }

  return (
    <Card>
      <Stack gap="3">
        <div>
          <h2 className="m-0 font-[family-name:var(--font-display)] text-[length:var(--text-lg)] font-semibold text-text">
            Bonus: reflect on your reading
          </h2>
          <p className="m-0 mt-[var(--space-1)] text-[length:var(--text-sm)] text-text-muted">
            Optional — {prompt}
          </p>
        </div>

        {saved ? (
          <Notice tone="success">
            Saved as a note on your highlight. You can find it in{" "}
            <Link href="/notes" className="underline">
              Notes
            </Link>
            .
          </Notice>
        ) : highlights.length === 0 ? (
          <p className="m-0 text-[length:var(--text-sm)] text-text-muted">
            Highlight a sentence in{" "}
            <Link href={articleHref} className="text-primary-text hover:underline">
              today&apos;s article
            </Link>
            , then come back to attach your reflection to it.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-[var(--space-3)]">
            <Field label="Attach it to a highlight">
              <Select value={highlightId} onChange={(event) => chooseHighlight(event.currentTarget.value)} disabled={busy}>
                {highlights.map((highlight) => (
                  <option key={highlight.id} value={highlight.id}>
                    {quotePreview(highlight.quote)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Your sentence" hint="Saved as this highlight's note (it replaces any note it already has).">
              <Textarea
                value={sentence}
                onChange={(event) => setSentence(event.currentTarget.value)}
                maxLength={maxLength}
                rows={2}
                disabled={busy}
              />
            </Field>
            {error ? (
              <p role="alert" className="m-0 text-[length:var(--text-sm)] text-danger-text">
                {error}
              </p>
            ) : null}
            <FormActions align="start">
              <Button type="submit" size="sm" disabled={busy || !sentence.trim()}>
                {busy ? "Saving…" : "Save reflection"}
              </Button>
            </FormActions>
          </form>
        )}
      </Stack>
    </Card>
  );
}
