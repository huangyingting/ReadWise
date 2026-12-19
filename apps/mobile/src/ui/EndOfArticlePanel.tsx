import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ArticleSummary } from "@readwise/contracts";
import type { DifficultyVote } from "@/api/reader-tools";
import { ChoiceChips } from "./ChoiceChips";
import { AppText, Button, Inline, Stack } from "./primitives";
import { radius, space, useTheme } from "./theme";

const VOTES: { value: DifficultyVote; label: string }[] = [
  { value: "too_easy", label: "Too easy" },
  { value: "just_right", label: "Just right" },
  { value: "too_hard", label: "Too hard" },
];

/**
 * Shown when the learner reaches the end of an article: rate it, check
 * understanding, or read on. It sits below the reader (not over it), so the
 * reader shrinks and the article's last lines stay readable.
 */
export function EndOfArticlePanel({
  vote,
  voting,
  voteError,
  onVote,
  onCheckUnderstanding,
  next,
  onNext,
  onClose,
}: {
  vote: DifficultyVote | null;
  voting: boolean;
  voteError: string | null;
  onVote: (vote: DifficultyVote) => void;
  onCheckUnderstanding: () => void;
  next: ArticleSummary | null;
  onNext: (article: ArticleSummary) => void;
  onClose: () => void;
}) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.panel, { marginBottom: insets.bottom + space[3], backgroundColor: palette.surfaceRaised, borderColor: palette.border }]}
      accessibilityLabel="Finished the article"
    >
      <Stack gap={3}>
        <Inline>
          <View style={{ flex: 1 }}>
            <AppText variant="heading">Finished!</AppText>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={12} onPress={onClose}>
            <Ionicons name="close" size={22} color={palette.textMuted} />
          </Pressable>
        </Inline>
        <Stack gap={2}>
          <AppText variant="label" muted>
            How was the difficulty?
          </AppText>
          <ChoiceChips label="How was the difficulty?" options={VOTES} selected={vote ? [vote] : []} onToggle={(value) => !voting && onVote(value)} />
          {voteError ? <AppText tone="danger">{voteError}</AppText> : null}
          {vote && !voting && !voteError ? (
            <AppText variant="caption" tone="success">
              Thanks — that helps pick your next articles.
            </AppText>
          ) : null}
        </Stack>
        <Button label="Check understanding" variant="secondary" onPress={onCheckUnderstanding} />
        {next ? <Button label={`Next: ${next.title}`} variant="ghost" onPress={() => onNext(next)} /> : null}
      </Stack>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { marginHorizontal: space[4], marginTop: space[2], padding: space[4], borderRadius: radius.lg, borderWidth: 1 },
});
