import { Pressable, StyleSheet, Text, View } from "react-native";
import { radius, space, type, useTheme } from "./theme";

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  const { palette } = useTheme();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={[styles.track, { backgroundColor: palette.bgSubtle }]}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={[
              styles.segment,
              options.length > 3 ? styles.fitLabel : styles.equal,
              selected && { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            {/* One line, shrinking slightly before it truncates: a large system font would otherwise break words ("Readi-ng"). */}
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[styles.label, { color: selected ? palette.text : palette.textMuted }]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: "row", borderRadius: radius.md, padding: 3, gap: 3 },
  segment: {
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: "transparent",
    paddingHorizontal: space[1],
  },
  equal: { flex: 1 },
  // Many segments on a narrow phone: each starts at its label's width and shares
  // what is left, so a long label ("Reading") is not squeezed into an equal share.
  fitLabel: { flexGrow: 1, flexShrink: 1, flexBasis: "auto" },
  label: { fontSize: type.sm, fontWeight: "600" },
});
