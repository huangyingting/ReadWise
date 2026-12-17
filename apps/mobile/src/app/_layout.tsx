import { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { ApiError } from "@readwise/contracts";
import { DEFAULT_STALE_MS } from "@/api/queries";
import { AuthProvider, useAuth } from "@/auth/AuthProvider";
import { installGlobalErrorHandler, installRejectionTracker } from "@/lib/error-reporting";
import { LoadingState } from "@/ui/primitives";
import { useTheme } from "@/ui/theme";

/** Retry transient failures only; 4xx responses will not change on retry. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status < 500) return false;
  return failureCount < 2;
}

const withHeader = { headerShown: true, headerBackTitle: "Back" } as const;

// Uncaught JavaScript errors are reported before the default handler runs (#1345).
installGlobalErrorHandler();
installRejectionTracker();

/**
 * Last resort for failures in the layouts themselves; each screen exports its
 * own boundary, so a failing screen keeps the navigation around it (#1345).
 */
export { ErrorBoundary } from "@/ui/RecoveryScreen";

function RootNavigator() {
  const { status } = useAuth();
  const { palette } = useTheme();
  if (status === "loading") return <LoadingState label="Starting ReadWise" />;
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        // Android: a fade costs about 30% less drawing than the default slide per
        // screen change (measured on opening an article); iOS keeps its native push.
        animation: Platform.OS === "android" ? "fade" : "default",
        contentStyle: { backgroundColor: palette.bg },
        headerStyle: { backgroundColor: palette.surface },
        headerTintColor: palette.primaryText,
        headerTitleStyle: { color: palette.text },
      }}
    >
      <Stack.Protected guard={status === "signedIn"} redirectTo="sign-in">
        {/* The bottom of the stack, so nothing animates over it: it shows the window background, painted once. */}
        <Stack.Screen name="(tabs)" options={{ contentStyle: { backgroundColor: "transparent" } }} />
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="article/[id]/index" options={{ ...withHeader, title: "" }} />
        <Stack.Screen name="article/[id]/quiz" options={withHeader} />
        <Stack.Screen name="article/[id]/listen" options={withHeader} />
        <Stack.Screen name="article/[id]/translation" options={withHeader} />
        <Stack.Screen name="article/[id]/tutor" options={withHeader} />
        <Stack.Screen name="article/[id]/vocabulary" options={withHeader} />
        <Stack.Screen name="import" options={withHeader} />
        <Stack.Screen name="article/[id]/lists" options={{ ...withHeader, presentation: "modal" }} />
        <Stack.Screen name="article/[id]/report" options={{ ...withHeader, presentation: "modal" }} />
        <Stack.Screen name="lists/[id]" options={withHeader} />
        <Stack.Screen name="assignments" options={withHeader} />
        <Stack.Screen name="placement" options={withHeader} />
        <Stack.Screen name="settings/profile" options={withHeader} />
        <Stack.Screen name="settings/reminders" options={withHeader} />
      </Stack.Protected>
      <Stack.Protected guard={status === "signedOut"} redirectTo="(tabs)">
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
      <Stack.Screen name="auth" />
    </Stack>
  );
}

export default function RootLayout() {
  const { palette } = useTheme();
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: shouldRetry, staleTime: DEFAULT_STALE_MS } } }),
  );
  // The window paints the app background, so the tabs need no background of their own.
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(palette.bg);
  }, [palette.bg]);
  // Returning to the app counts as focus, so stale data (for example yesterday's
  // Today plan after tapping a reminder) refetches; fresh data is reused.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => focusManager.setFocused(state === "active"));
    return () => subscription.remove();
  }, []);
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <StatusBar style={palette.scheme === "dark" ? "light" : "dark"} />
          <RootNavigator />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
