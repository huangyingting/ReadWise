import { useState } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ArticleHighlight } from "@readwise/contracts";
import { AppText, Button, Stack, TextField } from "./primitives";
import { HIGHLIGHT_COLORS, radius, space, useTheme, type HighlightColor } from "./theme";

const COLOR_LABELS: Record<HighlightColor, string> = { yellow: "Yellow", green: "Green", blue: "Blue", pink: "Pink" };
/** The server's limit for a highlight note. */
const NOTE_MAX = 2000;

export function isHighlightColor(value: string | null): value is HighlightColor {
  return (HIGHLIGHT_COLORS as readonly string[]).includes(value ?? "");
}

/** The note field; keyed by highlight and saved note so it restarts from the stored note. */
function NoteEditor({ savedNote, busy, onSave }: { savedNote: string; busy: boolean; onSave: (note: string | null) => void }) {
  const [note, setNote] = useState(savedNote);
  return (
    <Stack gap={2}>
      <TextField label="Note" value={note} onChangeText={setNote} maxLength={NOTE_MAX} multiline placeholder="Add a note…" />
      <Button
        label="Save note"
        variant="secondary"
        disabled={note.trim() === savedNote.trim()}
        loading={busy}
        onPress={() => onSave(note.trim() || null)}
      />
    </Stack>
  );
}

/** One of the learner's highlights in the reader: change its colour or note, make a flashcard, or delete it. */
export function HighlightSheet({
  highlight,
  busy,
  error,
  card,
  onColor,
  onSaveNote,
  onAddCard,
  onDelete,
  onClose,
}: {
  highlight: ArticleHighlight | null;
  busy: boolean;
  error: string | null;
  card: "created" | "existing" | null;
  onColor: (color: HighlightColor) => void;
  onSaveNote: (note: string | null) => void;
  onAddCard: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const { palette, reader } = useTheme();
  const insets = useSafeAreaInsets();
  const savedNote = highlight?.note ?? "";
  const color = isHighlightColor(highlight?.color ?? null) ? (highlight?.color as HighlightColor) : "yellow";

  return (
    <Modal visible={highlight !== null} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close highlight" accessibilityRole="button" />
        <View
          style={[
            styles.sheet,
            { backgroundColor: palette.surfaceRaised, borderColor: palette.border, paddingBottom: insets.bottom + space[4] },
          ]}
          accessibilityViewIsModal
        >
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space[4] }}>
            <View style={[styles.quote, { backgroundColor: reader.highlight[color] }]}>
              <AppText>“{highlight?.quote ?? ""}”</AppText>
            </View>
            <View accessibilityRole="radiogroup" accessibilityLabel="Highlight colour" style={styles.colors}>
              {HIGHLIGHT_COLORS.map((option) => (
                <Pressable
                  key={option}
                  accessibilityRole="radio"
                  accessibilityLabel={COLOR_LABELS[option]}
                  accessibilityState={{ selected: option === color, disabled: busy }}
                  disabled={busy}
                  hitSlop={6}
                  onPress={() => option !== color && onColor(option)}
                  style={[
                    styles.swatch,
                    {
                      backgroundColor: reader.highlight[option],
                      borderColor: option === color ? palette.primary : palette.border,
                      borderWidth: option === color ? 3 : 1,
                    },
                  ]}
                />
              ))}
            </View>
            <NoteEditor key={`${highlight?.id}:${savedNote}`} savedNote={savedNote} busy={busy} onSave={onSaveNote} />
            {error ? <AppText tone="danger">{error}</AppText> : null}
            <Stack gap={2}>
              {card ? (
                <AppText variant="caption" tone="success">
                  {card === "created" ? "Added to your flashcards" : "Already in your flashcards"}
                </AppText>
              ) : (
                <Button label="Add to flashcards" variant="ghost" disabled={busy} onPress={onAddCard} />
              )}
              <Button label="Delete highlight" variant="danger" disabled={busy} onPress={onDelete} />
              <Button label="Close" variant="ghost" onPress={onClose} />
            </Stack>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: {
    maxHeight: "85%",
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: 1,
    padding: space[5],
  },
  quote: { borderRadius: radius.sm, padding: space[3] },
  colors: { flexDirection: "row", gap: space[4] },
  swatch: { width: 36, height: 36, borderRadius: radius.pill },
});
