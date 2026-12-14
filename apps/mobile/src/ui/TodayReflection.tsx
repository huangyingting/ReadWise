import { useState } from "react";
import type { ArticleHighlight } from "@readwise/contracts";
import { useArticleHighlights, useSaveReflection } from "@/api/collections";
import { ChoiceChips } from "./ChoiceChips";
import { AppText, Button, Card, Stack, TextField, errorMessage } from "./primitives";

const QUOTE_PREVIEW_MAX = 60;
/** The server's limit for a highlight note. */
const NOTE_MAX = 2000;

function preview(quote: string): string {
  return quote.length > QUOTE_PREVIEW_MAX ? `${quote.slice(0, QUOTE_PREVIEW_MAX - 1)}…` : quote;
}

/** The sentence field, keyed by highlight so it starts from that highlight's note (saving replaces it). */
function ReflectionForm({ highlight }: { highlight: ArticleHighlight }) {
  const save = useSaveReflection();
  const [sentence, setSentence] = useState(highlight.note ?? "");
  if (save.isSuccess) return <AppText tone="success">Saved as a note on your highlight.</AppText>;
  return (
    <Stack gap={2}>
      <TextField
        label="Your sentence"
        value={sentence}
        onChangeText={setSentence}
        maxLength={NOTE_MAX}
        multiline
        placeholder="It replaces this highlight's note."
      />
      {save.isError ? <AppText tone="danger">{errorMessage(save.error, "Could not save your reflection.")}</AppText> : null}
      <Button
        label="Save reflection"
        disabled={!sentence.trim()}
        loading={save.isPending}
        onPress={() => save.mutate({ highlightId: highlight.id, sentence: sentence.trim() })}
      />
    </Stack>
  );
}

/**
 * The optional "after reading" bonus on Today: one sentence about the article,
 * saved as the note of one of the learner's highlights in it. Never part of
 * Today's steps.
 */
export function TodayReflection({ articleId }: { articleId: string }) {
  const highlights = useArticleHighlights(articleId);
  const list = highlights.data?.highlights ?? [];
  const [chosenId, setChosenId] = useState<string | null>(null);
  const chosen = list.find((highlight) => highlight.id === chosenId) ?? list[0];

  return (
    <Card>
      <AppText variant="heading">Bonus: reflect on your reading</AppText>
      <AppText muted>Optional — write one sentence about what you just read.</AppText>
      {highlights.isPending ? null : !chosen ? (
        <AppText muted>Highlight a sentence in today&apos;s article, then come back to attach your reflection to it.</AppText>
      ) : (
        <Stack gap={3}>
          <ChoiceChips
            label="Attach it to a highlight"
            options={list.map((highlight) => ({ value: highlight.id, label: preview(highlight.quote) }))}
            selected={[chosen.id]}
            onToggle={setChosenId}
          />
          <ReflectionForm key={chosen.id} highlight={chosen} />
        </Stack>
      )}
    </Card>
  );
}
