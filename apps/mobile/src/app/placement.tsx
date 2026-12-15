import { useState } from "react";
import { Stack as RouterStack, router } from "expo-router";
import { useSubmitPlacement, usePlacementPassage } from "@/api/account";
import { ChoiceChips } from "@/ui/ChoiceChips";
import { AppText, Button, Card, ErrorState, LoadingState, Screen, Stack, errorMessage } from "@/ui/primitives";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

const SEED = "B1" as const;

/** A short passage with comprehension questions; the server recommends a starting level. */
export default function PlacementScreen() {
  const passage = usePlacementPassage(SEED);
  const submit = useSubmitPlacement();
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const header = <RouterStack.Screen options={{ title: "Level check" }} />;

  function finish(level: string) {
    router.dismissTo({ pathname: "/onboarding", params: { level } });
  }

  if (passage.isPending) return <Screen edges={[]}>{header}<LoadingState label="Loading passage" /></Screen>;
  if (passage.isError) {
    return (
      <Screen edges={[]}>
        {header}
        <ErrorState message={errorMessage(passage.error, "Could not load the level check.")} onRetry={() => void passage.refetch()} />
      </Screen>
    );
  }
  if (!passage.data.available) {
    return (
      <Screen edges={["bottom"]}>
        {header}
        <AppText>The level check is not available right now. Pick the level that feels closest — you can change it later.</AppText>
        <Button label="Back" variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }

  const { articleId, title, excerpt, questions } = passage.data.passage;
  const complete = questions.every((_, index) => answers[index] !== undefined);

  return (
    <Screen edges={["bottom"]}>
      {header}
      <Card>
        <AppText variant="heading">{title}</AppText>
        {excerpt ? <AppText>{excerpt}</AppText> : null}
      </Card>
      {questions.map((question, index) => (
        <Stack key={question.id} gap={2}>
          <AppText variant="label">
            {index + 1}. {question.question}
          </AppText>
          <ChoiceChips
            label={question.question}
            options={question.options.map((option, optionIndex) => ({ value: optionIndex, label: option }))}
            selected={answers[index] === undefined ? [] : [answers[index]]}
            onToggle={(value) => setAnswers((prev) => ({ ...prev, [index]: value }))}
          />
        </Stack>
      ))}
      {submit.isError ? <AppText tone="danger">{errorMessage(submit.error, "Could not score the check.")}</AppText> : null}
      <Button
        label="See my level"
        disabled={!complete}
        loading={submit.isPending}
        onPress={() =>
          submit.mutate(
            {
              articleId,
              seedLevel: SEED,
              totalCount: questions.length,
              correctCount: questions.filter((question, index) => answers[index] === question.correctIndex).length,
              lookupCount: 0,
            },
            { onSuccess: (result) => finish(result.recommendedLevel) },
          )
        }
      />
      <Button label="Skip" variant="ghost" onPress={() => router.back()} />
    </Screen>
  );
}
