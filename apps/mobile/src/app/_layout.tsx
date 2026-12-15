import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { Stack, type ErrorBoundaryProps } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { ApiError } from "@readwise/contracts";
import { AuthProvider, useAuth } from "@/auth/AuthProvider";
import { installGlobalErrorHandler } from "@/lib/error-reporting";
import { LoadingState } from "@/ui/primitives";
import { RecoveryScreen } from "@/ui/RecoveryScreen";
import { useTheme } from "@/ui/theme";

/** Retry transient failures only; 4xx responses will not change on retry. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status < 500) return false;
  return failureCount < 2;
}

const withHeader = { headerShown: true, headerBackTitle: "Back" } as const;

// Uncaught JavaScript errors are reported before the default handler runs (#1345).
installGlobalErrorHandler();

/** A screen that throws while rendering shows the recovery screen and is reported (#1345). */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return <RecoveryScreen error={error} retry={retry} />;
}

function RootNavigator() {
  const { status } = useAuth();
  const { palette } = useTheme();
  if (status === "loading") return <LoadingState label="Starting ReadWise" />;
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: palette.bg },
        headerStyle: { backgroundColor: palette.surface },
        headerTintColor: palette.primaryText,
        headerTitleStyle: { color: palette.text },
      }}
    >
      <Stack.Protected guard={status === "signedIn"} redirectTo="sign-in">
        <Stack.Screen name="(tabs)" />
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
    () => new QueryClient({ defaultOptions: { queries: { retry: shouldRetry, staleTime: 30_000 } } }),
  );
  // Returning to the app counts as focus, so stale data (for example yesterday's
  // Today plan after tapping a reminder) refetches.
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
