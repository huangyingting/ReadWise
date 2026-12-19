import { useEffect, useState } from "react";
import type { ErrorBoundaryProps } from "expo-router";
import { View } from "react-native";
import { errorReference, ERROR_REFERENCE_LENGTH } from "@readwise/contracts";
import { reportAppError } from "@/lib/error-reporting";
import { AppText, Button, Stack } from "./primitives";
import { space, useTheme } from "./theme";

/**
 * Shown by the root error boundary when a screen fails to render (#1345). It
 * reports the error once and shows a reference the learner can pass on: the
 * failed request's for a server error, otherwise the report's. Rendered
 * outside the app's providers, so it uses none of them.
 */
export function RecoveryScreen({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const { palette } = useTheme();
  const [reference, setReference] = useState<string | undefined>(() => errorReference(error));

  useEffect(() => {
    let active = true;
    void reportAppError(error, "app.render").then((requestId) => {
      if (active && requestId) setReference((current) => current ?? requestId.slice(0, ERROR_REFERENCE_LENGTH));
    });
    return () => {
      active = false;
    };
  }, [error]);

  // Centered content needs no safe-area insets, and the safe-area provider
  // may be the thing that failed.
  return (
    <View
      style={{ flex: 1, justifyContent: "center", padding: space[6], backgroundColor: palette.bg }}
      accessibilityRole="alert"
    >
      <Stack gap={4}>
        <AppText variant="title">Something went wrong</AppText>
        <AppText muted>
          ReadWise could not show this screen. Try again, and if it keeps happening, send the reference below to your
          site&apos;s administrator.
        </AppText>
        {reference ? <AppText muted>Reference: {reference}</AppText> : null}
        <Button label="Try again" onPress={() => void retry()} />
      </Stack>
    </View>
  );
}

/**
 * Every screen re-exports this as its Expo Router `ErrorBoundary`, so a screen
 * that fails to render shows the recovery screen in place, with its header and
 * back button, while the rest of the app stays mounted. The root layout's
 * boundary is the last resort for failures in the layouts themselves.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return <RecoveryScreen error={error} retry={retry} />;
}
