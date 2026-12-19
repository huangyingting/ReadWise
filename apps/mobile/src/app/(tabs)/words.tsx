import { useState } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import type { Highlight, SavedWord } from "@readwise/contracts";
import { useAddHighlightToFlashcards, useDeleteHighlight, useHighlights } from "@/api/collections";
import { queryKeys, useUnsaveWord, useWords } from "@/api/queries";
import { useRefreshOnReturn } from "@/api/refresh";
import { PagedList } from "@/ui/PagedList";
import { AppText, Button, Card, Stack, TextField } from "@/ui/primitives";
import { SegmentedControl } from "@/ui/SegmentedControl";
import { useDebounced } from "@/lib/use-debounced";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

type Filter = "all" | "due" | "new";
type Collection = "words" | "highlights";

function WordRow({ word, onRemove, removing }: { word: SavedWord; onRemove: () => void; removing: boolean }) {
  return (
    <Card>
      <AppText variant="heading">{word.word}</AppText>
      {word.explanation ? <AppText>{word.explanation}</AppText> : null}
      {word.contextSentence ? (
        <AppText variant="caption" muted>
          {word.contextSentence}
        </AppText>
      ) : null}
      <Button label="Remove" variant="ghost" loading={removing} onPress={onRemove} accessibilityLabel={`Remove ${word.word}`} />
    </Card>
  );
}

type CardState = "created" | "existing";

function HighlightRow({
  highlight,
  onRemove,
  removing,
  card,
  onAddCard,
  addingCard,
}: {
  highlight: Highlight;
  onRemove: () => void;
  removing: boolean;
  card: CardState | undefined;
  onAddCard: () => void;
  addingCard: boolean;
}) {
  return (
    <Card
      onPress={() => router.push({ pathname: "/article/[id]", params: { id: highlight.article.id } })}
      accessibilityLabel={`Highlight from ${highlight.article.title}`}
    >
      <AppText>“{highlight.quote}”</AppText>
      {highlight.note ? <AppText muted>{highlight.note}</AppText> : null}
      <AppText variant="caption" tone="primary">
        {highlight.article.title}
      </AppText>
      {card ? (
        <AppText variant="caption" tone="success">
          {card === "created" ? "Added to your flashcards" : "Already in your flashcards"}
        </AppText>
      ) : (
        <Button label="Add to flashcards" variant="ghost" loading={addingCard} onPress={onAddCard} />
      )}
      <Button label="Delete" variant="ghost" loading={removing} onPress={onRemove} accessibilityLabel="Delete highlight" />
    </Card>
  );
}

const WORDS_KEYS = [["words"], queryKeys.highlights];

export default function WordsScreen() {
  const [collection, setCollection] = useState<Collection>("words");
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  // Searches per pause in typing, and loads only the collection on screen.
  const q = useDebounced(search.trim());
  const words = useWords(filter, q, collection === "words");
  const unsave = useUnsaveWord();
  const highlights = useHighlights(collection === "highlights");
  // Words and highlights saved while reading appear when the tab is next shown.
  useRefreshOnReturn(WORDS_KEYS);
  const deleteHighlight = useDeleteHighlight();
  const addCard = useAddHighlightToFlashcards();
  const [cards, setCards] = useState<Record<string, CardState>>({});
  const total = collection === "words" ? words.data?.pages[0]?.total : highlights.data?.pages[0]?.total;

  const header = (
    <Stack gap={4}>
      <Stack gap={1}>
        <AppText variant="title">Words</AppText>
        {total !== undefined ? <AppText muted>{total} saved</AppText> : null}
      </Stack>
      <SegmentedControl
        label="Saved collection"
        value={collection}
        onChange={setCollection}
        options={[
          { value: "words", label: "Words" },
          { value: "highlights", label: "Highlights" },
        ]}
      />
      {collection === "words" ? (
        <Stack gap={4}>
          <TextField label="Search words" value={search} onChangeText={setSearch} autoCapitalize="none" autoCorrect={false} />
          <SegmentedControl
            label="Word filter"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All" },
              { value: "due", label: "Due" },
              { value: "new", label: "New" },
            ]}
          />
        </Stack>
      ) : null}
      {unsave.isError ? <AppText tone="danger">Could not remove that word. Try again.</AppText> : null}
      {deleteHighlight.isError ? <AppText tone="danger">Could not delete that highlight. Try again.</AppText> : null}
      {addCard.isError ? <AppText tone="danger">Could not add that highlight to your flashcards. Try again.</AppText> : null}
    </Stack>
  );

  if (collection === "highlights") {
    return (
      <SafeAreaView style={{ flex: 1 }} edges={["top"]}>
        <PagedList
          query={highlights}
          queryKey={queryKeys.highlights}
          header={header}
          renderItem={(highlight) => (
            <HighlightRow
              highlight={highlight}
              removing={deleteHighlight.isPending && deleteHighlight.variables === highlight.id}
              onRemove={() => deleteHighlight.mutate(highlight.id)}
              card={cards[highlight.id]}
              addingCard={addCard.isPending && addCard.variables === highlight.id}
              onAddCard={() =>
                addCard.mutate(highlight.id, {
                  onSuccess: ({ created }) => setCards((prev) => ({ ...prev, [highlight.id]: created ? "created" : "existing" })),
                })
              }
            />
          )}
          emptyTitle="No highlights yet"
          emptyDescription="Select text while reading and tap Highlight to save a passage."
          errorFallback="Could not load your highlights."
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1 }} edges={["top"]}>
      <PagedList
        query={words}
        queryKey={queryKeys.words(filter, q)}
        header={header}
        renderItem={(word) => (
          <WordRow
            word={word}
            removing={unsave.isPending && unsave.variables === word.word}
            onRemove={() => unsave.mutate(word.word)}
          />
        )}
        emptyTitle="No words yet"
        emptyDescription="Tap a word while reading to look it up and save it."
        errorFallback="Could not load your words."
      />
    </SafeAreaView>
  );
}
