/**
 * Shared mobile UI primitives. Screens compose these instead of styling
 * buttons, fields, and loading/empty/error states by hand.
 */
import { use, type ReactNode } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { withErrorReference } from "@readwise/contracts";
import { radius, space, type, useTheme } from "./theme";

type TextVariant = "title" | "heading" | "body" | "caption" | "label";

const textStyles = StyleSheet.create({
  title: { fontSize: type["2xl"], fontWeight: "700", lineHeight: 34 },
  heading: { fontSize: type.lg, fontWeight: "600", lineHeight: 25 },
  body: { fontSize: type.base, lineHeight: 23 },
  caption: { fontSize: type.sm, lineHeight: 19 },
  label: { fontSize: type.sm, fontWeight: "600", lineHeight: 19 },
});

export function AppText({
  variant = "body",
  muted = false,
  tone,
  children,
  numberOfLines,
  accessibilityRole,
}: {
  variant?: TextVariant;
  muted?: boolean;
  tone?: "primary" | "danger" | "success";
  children: ReactNode;
  numberOfLines?: number;
  accessibilityRole?: "header" | "text";
}) {
  const { palette } = useTheme();
  const color =
    tone === "primary"
      ? palette.primaryText
      : tone === "danger"
        ? palette.danger
        : tone === "success"
          ? palette.success
          : muted
            ? palette.textMuted
            : palette.text;
  return (
    <Text
      style={[textStyles[variant], { color }]}
      numberOfLines={numberOfLines}
      accessibilityRole={accessibilityRole ?? (variant === "title" || variant === "heading" ? "header" : undefined)}
    >
      {children}
    </Text>
  );
}

export function Stack({ gap = 3, children, style }: { gap?: keyof typeof space; children: ReactNode; style?: ViewStyle }) {
  return <View style={[{ gap: space[gap] }, style]}>{children}</View>;
}

export function Inline({ gap = 2, children }: { gap?: keyof typeof space; children: ReactNode }) {
  return <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: space[gap] }}>{children}</View>;
}

/** Screen container: safe-area aware, themed background, optional scrolling. */
/**
 * Keeps focused inputs above the keyboard. Android apps are edge-to-edge, so
 * the window no longer resizes for the keyboard; `padding` is needed on both
 * platforms. The view measures itself relative to its parent, so the offset
 * is the navigation header's height (0 outside a header).
 */
export function KeyboardAware({ children }: { children: ReactNode }) {
  const headerHeight = use(HeaderHeightContext) ?? 0;
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={{ flex: 1 }}>
      {children}
    </KeyboardAvoidingView>
  );
}

export function Screen({
  children,
  scroll = true,
  edges = ["top"],
}: {
  children: ReactNode;
  scroll?: boolean;
  edges?: ("top" | "bottom")[];
}) {
  const content = scroll ? (
    <ScrollView contentContainerStyle={styles.screenContent} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.screenContent, { flex: 1 }]}>{children}</View>
  );
  // No background: the root stack paints it, and every extra full-screen fill is drawn again each frame.
  return (
    <SafeAreaView style={{ flex: 1 }} edges={edges}>
      <KeyboardAware>{content}</KeyboardAware>
    </SafeAreaView>
  );
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export function Button({
  label,
  onPress,
  variant = "primary",
  loading = false,
  disabled = false,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const { palette } = useTheme();
  const inactive = disabled || loading;
  const colors: Record<ButtonVariant, { bg: string; pressed: string; fg: string; border: string }> = {
    primary: { bg: palette.primary, pressed: palette.primaryPressed, fg: palette.onPrimary, border: palette.primary },
    secondary: { bg: palette.surface, pressed: palette.bgSubtle, fg: palette.text, border: palette.borderStrong },
    ghost: { bg: "transparent", pressed: palette.bgSubtle, fg: palette.primaryText, border: "transparent" },
    danger: { bg: palette.surface, pressed: palette.dangerBg, fg: palette.danger, border: palette.danger },
  };
  const c = colors[variant];
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: pressed ? c.pressed : c.bg, borderColor: c.border, opacity: inactive ? 0.6 : 1 },
      ]}
    >
      {loading ? <ActivityIndicator color={c.fg} /> : <Text style={[styles.buttonLabel, { color: c.fg }]}>{label}</Text>}
    </Pressable>
  );
}

export function Card({
  children,
  onPress,
  accessibilityLabel,
}: {
  children: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const { palette } = useTheme();
  const base = [styles.card, { backgroundColor: palette.surface, borderColor: palette.border }];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [...base, pressed && { backgroundColor: palette.bgSubtle }]}
    >
      {children}
    </Pressable>
  );
}

export function Badge({ label, tone = "neutral" }: { label: string; tone?: "neutral" | "primary" | "success" | "warning" }) {
  const { palette } = useTheme();
  const tones = {
    neutral: { bg: palette.bgSubtle, fg: palette.textMuted },
    primary: { bg: palette.bgSubtle, fg: palette.primaryText },
    success: { bg: palette.successBg, fg: palette.success },
    warning: { bg: palette.warningBg, fg: palette.warning },
  };
  const t = tones[tone];
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }]}>
      <Text style={[styles.badgeLabel, { color: t.fg }]}>{label}</Text>
    </View>
  );
}

export function TextField({
  label,
  error,
  ...input
}: TextInputProps & { label: string; error?: string | null }) {
  const { palette } = useTheme();
  return (
    <View style={{ gap: space[1] }}>
      <AppText variant="label">{label}</AppText>
      <TextInput
        {...input}
        accessibilityLabel={label}
        placeholderTextColor={palette.textSubtle}
        style={[
          styles.input,
          { color: palette.text, backgroundColor: palette.surface, borderColor: error ? palette.danger : palette.borderStrong },
        ]}
      />
      {error ? <AppText variant="caption" tone="danger">{error}</AppText> : null}
    </View>
  );
}

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  const { palette } = useTheme();
  return (
    <View style={styles.state} accessibilityRole="progressbar" accessibilityLabel={label}>
      <ActivityIndicator color={palette.primary} />
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.state} accessibilityRole="alert">
      <Stack gap={3} style={{ alignItems: "center" }}>
        <AppText tone="danger">{message}</AppText>
        {onRetry ? <Button label="Try again" variant="secondary" onPress={onRetry} /> : null}
      </Stack>
    </View>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <View style={styles.state}>
      <Stack gap={2} style={{ alignItems: "center" }}>
        <AppText variant="heading">{title}</AppText>
        {description ? <AppText muted>{description}</AppText> : null}
        {action}
      </Stack>
    </View>
  );
}

/** Small summary for any thrown value, without leaking internal details. */
export function errorMessage(error: unknown, fallback = "Something went wrong."): string {
  if (error && typeof error === "object" && "name" in error && error.name === "ApiError" && "message" in error) {
    // A server error (5xx) ends with "(Ref: …)" so support can find it (#1344).
    return withErrorReference(String(error.message) || fallback, error);
  }
  return fallback;
}

const styles = StyleSheet.create({
  screenContent: { padding: space[5], gap: space[5] },
  button: {
    minHeight: 48,
    paddingHorizontal: space[5],
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonLabel: { fontSize: type.base, fontWeight: "600" },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: space[4], gap: space[2] },
  badge: { borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2, alignSelf: "flex-start" },
  badgeLabel: { fontSize: type.xs, fontWeight: "600" },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space[3], fontSize: type.base },
  state: { paddingVertical: space[8], alignItems: "center", justifyContent: "center" },
});
