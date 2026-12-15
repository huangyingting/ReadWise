import { Stack as RouterStack, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys, useSaveWord } from "@/api/queries";
import { useArticleVocabulary } from "@/api/reader-tools";
import { AppText, Badge, Button, Card, EmptyState, ErrorState, Inline, LoadingState, Screen, errorMessage } from "@/ui/primitives";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

const TIER_LABELS = { top1k: "Very common", top5k: "Common", academic: "Academic" } as const;

export default function VocabularyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const vocabulary = useArticleVocabulary(id);
  const save = useSaveWord();
  const header = <RouterStack.Screen options={{ title: "Key words" }} />;

  if (vocabulary.isPending) return <Screen edges={[]}>{header}<LoadingState label="Finding key words" /></Screen>;
  if (vocabulary.isError) {
    return (
      <Screen edges={[]}>
        {header}
        <ErrorState message={errorMessage(vocabulary.error, "Could not load key words.")} onRetry={() => void vocabulary.refetch()} />
      </Screen>
    );
  }
  if (vocabulary.data.items.length === 0) {
    return (
      <Screen edges={[]}>
        {header}
        <EmptyState title="No key words yet" description="Key words for this article are not available right now." />
      </Screen>
    );
  }
  return (
    <Screen edges={["bottom"]}>
      {header}
      {save.isError ? <AppText tone="danger">{errorMessage(save.error, "Could not save that word.")}</AppText> : null}
      {vocabulary.data.items.map((item) => (
        <Card key={item.word}>
          <Inline>
            <AppText variant="heading">{item.word}</AppText>
            {item.frequencyTier ? <Badge label={TIER_LABELS[item.frequencyTier]} tone="primary" /> : null}
          </Inline>
          <AppText>{item.explanation}</AppText>
          {item.example ? <AppText muted>“{item.example}”</AppText> : null}
          <Button
            label={item.saved ? "Saved to your words" : "Save word"}
            variant="secondary"
            disabled={item.saved}
            loading={save.isPending && save.variables?.word === item.word}
            onPress={() =>
              save.mutate(
                { word: item.word, explanation: item.explanation, example: item.example || undefined, articleId: id },
                { onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.vocabulary(id) }) },
              )
            }
          />
        </Card>
      ))}
    </Screen>
  );
}
