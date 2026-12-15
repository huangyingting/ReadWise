import { ScrollView, StyleSheet, View } from "react-native";
import type { ArticleReadingLevel, ReadingLevelKey } from "@readwise/contracts";
import { ChoiceChips } from "./ChoiceChips";
import { AppText } from "./primitives";
import { space, useTheme } from "./theme";

/**
 * The article's reading levels above the reader (only for leveled articles).
 * The learner's recommended level is marked; a teacher's assignment lock is
 * shown instead of choices.
 */
export function ReadingLevelBar({
  readingLevel,
  onChange,
}: {
  readingLevel: ArticleReadingLevel;
  onChange: (level: ReadingLevelKey) => void;
}) {
  const { palette } = useTheme();
  if (readingLevel.options.length === 0) return null;
  const current = readingLevel.options.find((option) => option.key === readingLevel.key);

  return (
    <View style={[styles.bar, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      {readingLevel.locked ? (
        <AppText variant="caption" muted>
          Reading level set by your teacher: {current?.label ?? readingLevel.key}
        </AppText>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scroll}>
          <ChoiceChips
            label="Reading level"
            options={readingLevel.options.map((option) => ({
              value: option.key,
              label: option.recommended ? `${option.label} · For you` : option.label,
            }))}
            selected={[readingLevel.key]}
            onToggle={onChange}
          />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: space[4], paddingVertical: space[2], borderBottomWidth: 1 },
  scroll: { paddingRight: space[4] },
});
