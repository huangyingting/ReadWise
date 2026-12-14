import { Pressable, StyleSheet, Text, View } from "react-native";
import { radius, space, type, useTheme } from "./theme";

/** Wrapping single- or multi-select chips (radio or checkbox semantics). */
export function ChoiceChips<T extends string | number>({
  label,
  options,
  selected,
  onToggle,
  multiple = false,
}: {
  label: string;
  options: { value: T; label: string }[];
  selected: readonly T[];
  onToggle: (value: T) => void;
  multiple?: boolean;
}) {
  const { palette } = useTheme();
  return (
    <View accessibilityRole={multiple ? undefined : "radiogroup"} accessibilityLabel={label} style={styles.wrap}>
      {options.map((option) => {
        const on = selected.includes(option.value);
        return (
          <Pressable
            key={String(option.value)}
            accessibilityRole={multiple ? "checkbox" : "radio"}
            accessibilityState={multiple ? { checked: on } : { selected: on }}
            onPress={() => onToggle(option.value)}
            style={[
              styles.chip,
              { borderColor: on ? palette.primary : palette.borderStrong, backgroundColor: on ? palette.primary : palette.surface },
            ]}
          >
            <Text style={[styles.label, { color: on ? palette.onPrimary : palette.text }]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space[2] },
  chip: { minHeight: 40, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space[4], justifyContent: "center" },
  label: { fontSize: type.sm, fontWeight: "600" },
});
