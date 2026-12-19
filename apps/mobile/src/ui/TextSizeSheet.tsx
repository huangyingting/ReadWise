import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TEXT_SIZES, TEXT_SIZE_LABELS, type TextSize } from "@/reader/text-size";
import { AppText, Button } from "./primitives";
import { SegmentedControl } from "./SegmentedControl";
import { radius, space, useTheme } from "./theme";

/** Picks the reader's text size; the change applies to the open article at once. */
export function TextSizeSheet({
  visible,
  size,
  onChange,
  onClose,
}: {
  visible: boolean;
  size: TextSize;
  onChange: (size: TextSize) => void;
  onClose: () => void;
}) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close text size" accessibilityRole="button" />
      <View
        style={[styles.sheet, { backgroundColor: palette.surfaceRaised, borderColor: palette.border, paddingBottom: insets.bottom + space[4] }]}
        accessibilityViewIsModal
      >
        <AppText variant="heading">Text size</AppText>
        <SegmentedControl
          label="Text size"
          options={TEXT_SIZES.map((value) => ({ value, label: TEXT_SIZE_LABELS[value] }))}
          value={size}
          onChange={onChange}
        />
        <AppText variant="caption" muted>
          Sizes follow your phone&apos;s text size setting.
        </AppText>
        <Button label="Done" variant="ghost" onPress={onClose} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, borderWidth: 1, padding: space[5], gap: space[3] },
});
