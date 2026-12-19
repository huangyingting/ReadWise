import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText, Button } from "./primitives";
import { radius, space, useTheme } from "./theme";

/** Floats over the reader while text is selected; the system copy menu stays available. */
export function SelectionBar({
  saving,
  error,
  onHighlight,
}: {
  saving: boolean;
  error: string | null;
  onHighlight: () => void;
}) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.bar,
        { bottom: insets.bottom + space[4], backgroundColor: palette.surfaceRaised, borderColor: palette.border },
      ]}
    >
      {error ? <AppText tone="danger">{error}</AppText> : null}
      <Button label="Highlight" loading={saving} onPress={onHighlight} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: space[5],
    right: space[5],
    gap: space[2],
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: 1,
  },
});
