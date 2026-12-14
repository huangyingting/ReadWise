import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { DictionaryEntry } from "@readwise/contracts";
import { AppText, Badge, Button, ErrorState, Inline, LoadingState, Stack } from "./primitives";
import { radius, space, useTheme } from "./theme";

const TIER_LABELS = { top1k: "Very common", top5k: "Common", academic: "Academic" } as const;

/** First definition, formatted the way the web reader saves it. */
export function definitionSummary(entry: DictionaryEntry | undefined): { explanation?: string; example?: string } {
  const meaning = entry?.found ? entry.meanings[0] : undefined;
  const definition = meaning?.definitions[0];
  return {
    explanation: meaning && definition ? `(${meaning.partOfSpeech}) ${definition.definition}` : undefined,
    example: definition?.example ?? undefined,
  };
}

export function WordSheet({
  word,
  entry,
  loading,
  error,
  saved,
  saving,
  onSave,
  onRetry,
  onClose,
}: {
  word: string | null;
  entry: DictionaryEntry | undefined;
  loading: boolean;
  error: boolean;
  saved: boolean;
  saving: boolean;
  onSave: () => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={word !== null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close dictionary" accessibilityRole="button" />
      <View
        style={[
          styles.sheet,
          { backgroundColor: palette.surfaceRaised, borderColor: palette.border, paddingBottom: insets.bottom + space[4] },
        ]}
        accessibilityViewIsModal
      >
        <Stack gap={3}>
          <Inline>
            <AppText variant="title">{word ?? ""}</AppText>
            {entry?.frequencyTier ? <Badge label={TIER_LABELS[entry.frequencyTier]} tone="primary" /> : null}
          </Inline>
          {entry?.phonetic ? <AppText muted>{entry.phonetic}</AppText> : null}
          {entry?.lookedUp && entry.lookedUp.toLowerCase() !== (word ?? "").toLowerCase() ? (
            <AppText variant="caption" muted>
              from {entry.lookedUp}
            </AppText>
          ) : null}
        </Stack>
        <ScrollView style={{ maxHeight: 280 }} contentContainerStyle={{ gap: space[3], paddingVertical: space[3] }}>
          {loading ? (
            <LoadingState label="Looking up" />
          ) : error ? (
            <ErrorState message="Could not look up this word." onRetry={onRetry} />
          ) : entry && !entry.found ? (
            <AppText muted>No definition found.</AppText>
          ) : (
            entry?.meanings.slice(0, 3).map((meaning) => (
              <Stack key={meaning.partOfSpeech} gap={1}>
                <AppText variant="label" muted>
                  {meaning.partOfSpeech}
                </AppText>
                {meaning.definitions.slice(0, 2).map((definition, index) => (
                  <Stack key={index} gap={1}>
                    <AppText>{definition.definition}</AppText>
                    {definition.example ? <AppText muted>“{definition.example}”</AppText> : null}
                  </Stack>
                ))}
              </Stack>
            ))
          )}
        </ScrollView>
        <Stack gap={2}>
          <Button
            label={saved ? "Saved to your words" : "Save word"}
            disabled={saved || loading}
            loading={saving}
            onPress={onSave}
          />
          <Button label="Close" variant="ghost" onPress={onClose} />
        </Stack>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: 1,
    padding: space[5],
    gap: space[2],
  },
});
