import { useState } from "react";
import { KeyboardAvoidingView, Platform } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { SignInError } from "@/auth/session";
import { AppText, Button, Screen, Stack, TextField, errorMessage } from "@/ui/primitives";

export default function SignInScreen() {
  const { signInWithPassword, signInWithBrowser } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState<"password" | "browser" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: "password" | "browser", action: () => Promise<void>) {
    setPending(kind);
    setError(null);
    try {
      await action();
    } catch (err) {
      if (err instanceof SignInError && err.reason === "cancelled") setError(null);
      else setError(err instanceof SignInError ? err.message : errorMessage(err, "Could not sign in. Check your connection."));
    } finally {
      setPending(null);
    }
  }

  const canSubmit = email.trim().length > 2 && password.length > 0;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen edges={["top", "bottom"]}>
        <Stack gap={2}>
          <AppText variant="title">ReadWise</AppText>
          <AppText muted>Read real articles at your level and build your vocabulary.</AppText>
        </Stack>
        <Stack gap={4}>
          <TextField
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="username"
          />
          <TextField
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="password"
            textContentType="password"
            onSubmitEditing={() => canSubmit && void run("password", () => signInWithPassword(email.trim(), password))}
          />
          {error ? (
            <AppText tone="danger" accessibilityRole="text">
              {error}
            </AppText>
          ) : null}
          <Button
            label="Sign in"
            loading={pending === "password"}
            disabled={!canSubmit || pending !== null}
            onPress={() => void run("password", () => signInWithPassword(email.trim(), password))}
          />
        </Stack>
        <Stack gap={2}>
          <AppText muted variant="caption">
            Use Google, GitHub, or another sign-in method from the website:
          </AppText>
          <Button
            label="Continue in browser"
            variant="secondary"
            loading={pending === "browser"}
            disabled={pending !== null}
            onPress={() => void run("browser", signInWithBrowser)}
          />
        </Stack>
      </Screen>
    </KeyboardAvoidingView>
  );
}
