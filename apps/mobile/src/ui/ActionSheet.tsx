import { Modal, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText, Button, Stack } from "./primitives";
import { radius, space, useTheme } from "./theme";

export type SheetAction = {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
};

/** A bottom sheet listing actions; choosing one closes the sheet first. */
export function ActionSheet({
  title,
  visible,
  actions,
  onClose,
}: {
  title: string;
  visible: boolean;
  actions: SheetAction[];
  onClose: () => void;
}) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={`Close ${title}`} accessibilityRole="button" />
      <View
        style={[styles.sheet, { backgroundColor: palette.surfaceRaised, borderColor: palette.border, paddingBottom: insets.bottom + space[4] }]}
        accessibilityViewIsModal
      >
        <AppText variant="heading">{title}</AppText>
        <Stack gap={1}>
          {actions.map((action) => (
            <Pressable
              key={action.key}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              onPress={() => {
                onClose();
                action.onPress();
              }}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: palette.bgSubtle }]}
            >
              <Ionicons name={action.icon} size={22} color={palette.primaryText} />
              <AppText>{action.label}</AppText>
            </Pressable>
          ))}
        </Stack>
        <Button label="Cancel" variant="ghost" onPress={onClose} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, borderWidth: 1, padding: space[5], gap: space[3] },
  row: { flexDirection: "row", alignItems: "center", gap: space[3], minHeight: 48, paddingHorizontal: space[2], borderRadius: radius.md },
});
