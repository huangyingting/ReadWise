import { useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import { Stack as RouterStack, useLocalSearchParams } from "expo-router";
import type { QuizQuestion } from "@readwise/contracts";
import { useArticleQuiz, useQuizHistory, useSubmitQuiz } from "@/api/reader-tools";
import { AppText, Badge, Button, Card, EmptyState, ErrorState, Inline, LoadingState, Screen, Stack, errorMessage } from "@/ui/primitives";
import { radius, space, useTheme } from "@/ui/theme";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

function Option({
  label,
  selected,
  state,
  onPress,
}: {
  label: string;
  selected: boolean;
  state: "open" | "correct" | "wrong" | "missed";
  onPress: () => void;
}) {
  const { palette } = useTheme();
  const border =
    state === "correct" ? palette.success : state === "wrong" ? palette.danger : selected ? palette.primary : palette.border;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled: state !== "open" }}
      disabled={state !== "open"}
      onPress={onPress}
      style={[styles.option, { borderColor: border, backgroundColor: selected ? palette.bgSubtle : palette.surface }]}
    >
      <AppText>{label}</AppText>
      {state === "correct" ? <Badge label="Correct" tone="success" /> : null}
      {state === "missed" ? <Badge label="Answer" tone="success" /> : null}
    </Pressable>
  );
}

function optionState(question: QuizQuestion, index: number, chosen: number | undefined, submitted: boolean) {
  if (!submitted) return "open" as const;
  if (index === question.correctIndex) return chosen === index ? ("correct" as const) : ("missed" as const);
  return chosen === index ? ("wrong" as const) : ("open" as const);
}

export default function QuizScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const quiz = useArticleQuiz(id);
  const history = useQuizHistory(id);
  const submit = useSubmitQuiz(id);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const submitted = submit.isSuccess;
  const questions = quiz.data?.questions ?? [];
  const complete = questions.length > 0 && questions.every((_, index) => answers[index] !== undefined);

  const header = <RouterStack.Screen options={{ title: "Check understanding" }} />;
  if (quiz.isPending) return <Screen edges={[]}>{header}<LoadingState label="Preparing questions" /></Screen>;
  if (quiz.isError) {
    return (
      <Screen edges={[]}>
        {header}
        <ErrorState message={errorMessage(quiz.error, "Could not load the quiz.")} onRetry={() => void quiz.refetch()} />
      </Screen>
    );
  }
  if (questions.length === 0) {
    return (
      <Screen edges={[]}>
        {header}
        <EmptyState title="No quiz yet" description="Questions for this article are not available right now." />
      </Screen>
    );
  }

  return (
    <Screen edges={["bottom"]}>
      {header}
      {history.data?.best != null ? <AppText muted>Best score so far: {history.data.best}%</AppText> : null}
      {questions.map((question, index) => (
        <Card key={question.id}>
          <AppText variant="heading">
            {index + 1}. {question.question}
          </AppText>
          <Stack gap={2}>
            {question.options.map((option, optionIndex) => (
              <Option
                key={optionIndex}
                label={option}
                selected={answers[index] === optionIndex}
                state={optionState(question, optionIndex, answers[index], submitted)}
                onPress={() => setAnswers((prev) => ({ ...prev, [index]: optionIndex }))}
              />
            ))}
          </Stack>
          {submitted && question.explanation ? <AppText muted>{question.explanation}</AppText> : null}
        </Card>
      ))}
      {submit.data ? (
        <Card>
          <Inline>
            <AppText variant="heading">
              {submit.data.attempt.correctCount} of {submit.data.attempt.totalQuestions} correct
            </AppText>
            <Badge label={`${submit.data.attempt.scorePct}%`} tone="primary" />
          </Inline>
          <AppText muted>Best: {submit.data.best}%</AppText>
        </Card>
      ) : null}
      {submit.isError ? <AppText tone="danger">{errorMessage(submit.error, "Could not save your answers.")}</AppText> : null}
      {submitted ? (
        <Button
          label="Try again"
          variant="secondary"
          onPress={() => {
            setAnswers({});
            submit.reset();
          }}
        />
      ) : (
        <Button
          label="Check answers"
          disabled={!complete}
          loading={submit.isPending}
          onPress={() =>
            submit.mutate(questions.map((_, index) => ({ index, selectedIndex: answers[index] ?? 0 })))
          }
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  option: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    gap: space[1],
    justifyContent: "center",
  },
});
