import { useState } from "react";
import { FLASHCARD_GRADES, type FlashcardGrade } from "@readwise/contracts";
import { queryKeys, useFlashcards, useGradeFlashcard } from "@/api/queries";
import { useRefreshOnReturn } from "@/api/refresh";
import { currentCard, grade, isFinished, reveal, startReview, type ReviewState } from "@/study/session";
import { AppText, Button, Card, EmptyState, ErrorState, Inline, LoadingState, Screen, Stack, errorMessage } from "@/ui/primitives";
import { count } from "@/lib/count";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

const GRADE_LABELS: Record<FlashcardGrade, string> = { again: "Again", hard: "Hard", good: "Good", easy: "Easy" };

const STUDY_KEYS = [queryKeys.flashcards];

export default function StudyScreen() {
  const deck = useFlashcards();
  // Words saved while reading join the deck when the tab is next shown.
  useRefreshOnReturn(STUDY_KEYS);
  const gradeCard = useGradeFlashcard();
  const [review, setReview] = useState<ReviewState | null>(null);

  if (deck.isPending) {
    return (
      <Screen>
        <AppText variant="title">Study</AppText>
        <LoadingState />
      </Screen>
    );
  }
  if (deck.isError) {
    return (
      <Screen>
        <AppText variant="title">Study</AppText>
        <ErrorState message={errorMessage(deck.error, "Could not load your flashcards.")} onRetry={() => void deck.refetch()} />
      </Screen>
    );
  }

  if (!review) {
    const { cards, dueCount } = deck.data;
    return (
      <Screen>
        <AppText variant="title">Study</AppText>
        {cards.length === 0 ? (
          <EmptyState title="All caught up" description="Save words while reading and they will show up here for review." />
        ) : (
          <Card>
            <AppText variant="heading">{count(dueCount, "card")} due</AppText>
            <AppText muted>Recall each word, then rate how well you knew it.</AppText>
            <Button label="Start review" onPress={() => setReview(startReview(cards))} />
          </Card>
        )}
      </Screen>
    );
  }

  if (isFinished(review)) {
    return (
      <Screen>
        <AppText variant="title">Session complete</AppText>
        <Card>
          <AppText>You reviewed {count(review.cards.length, "card")}.</AppText>
          <AppText muted>
            {FLASHCARD_GRADES.map((g) => `${GRADE_LABELS[g]} ${review.counts[g]}`).join(" · ")}
          </AppText>
        </Card>
        <Button
          label="Done"
          onPress={() => {
            setReview(null);
            void deck.refetch();
          }}
        />
      </Screen>
    );
  }

  const card = currentCard(review);
  if (!card) return null;
  return (
    <Screen>
      <AppText variant="caption" muted>
        Card {review.index + 1} of {review.cards.length}
      </AppText>
      <Card>
        <AppText variant="title">{card.word}</AppText>
        {review.revealed ? (
          <Stack gap={2}>
            {card.explanation ? <AppText>{card.explanation}</AppText> : null}
            {card.example ? <AppText muted>“{card.example}”</AppText> : null}
            {card.contextSentence ? <AppText variant="caption" muted>{card.contextSentence}</AppText> : null}
          </Stack>
        ) : null}
      </Card>
      {review.revealed ? (
        <Inline gap={2}>
          {FLASHCARD_GRADES.map((value) => (
            <Button
              key={value}
              label={GRADE_LABELS[value]}
              variant={value === "again" ? "danger" : "secondary"}
              onPress={() => {
                gradeCard.mutate({ id: card.id, grade: value });
                setReview(grade(review, value));
              }}
            />
          ))}
        </Inline>
      ) : (
        <Button label="Show answer" onPress={() => setReview(reveal(review))} />
      )}
      {gradeCard.isError ? <AppText tone="danger">Your last rating did not sync. It will be asked again next time.</AppText> : null}
    </Screen>
  );
}
