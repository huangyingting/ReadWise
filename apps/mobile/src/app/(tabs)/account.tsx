import { useState } from "react";
import { Alert } from "react-native";
import { router } from "expo-router";
import { useDeleteAccount } from "@/api/account";
import { queryKeys, useMe, useStats } from "@/api/queries";
import { useRefreshOnReturn } from "@/api/refresh";
import { useAuth } from "@/auth/AuthProvider";
import { API_BASE_URL } from "@/config";
import { AppText, Badge, Button, Card, ErrorState, Inline, LoadingState, Screen, Stack, errorMessage } from "@/ui/primitives";
import { count } from "@/lib/count";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

const ACCOUNT_KEYS = [queryKeys.me, queryKeys.stats];

export default function AccountScreen() {
  const { signOut } = useAuth();
  const me = useMe();
  const stats = useStats();
  useRefreshOnReturn(ACCOUNT_KEYS);
  const deleteAccount = useDeleteAccount();
  const [signingOut, setSigningOut] = useState(false);

  function confirmDelete() {
    Alert.alert(
      "Delete your account?",
      "This permanently removes your profile, reading history, and saved words. It cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete account",
          style: "destructive",
          onPress: () => deleteAccount.mutate(undefined, { onSuccess: () => void signOut() }),
        },
      ],
    );
  }

  return (
    <Screen>
      <AppText variant="title">Account</AppText>
      {me.isPending ? (
        <LoadingState />
      ) : me.isError ? (
        <ErrorState message={errorMessage(me.error, "Could not load your account.")} onRetry={() => void me.refetch()} />
      ) : (
        <Card>
          <AppText variant="heading">{me.data.user.name ?? me.data.user.email ?? "Reader"}</AppText>
          {me.data.user.email ? <AppText muted>{me.data.user.email}</AppText> : null}
          <Inline>
            {me.data.profile?.level ? <Badge label={`Level ${me.data.profile.level}`} tone="primary" /> : null}
            {me.data.profile ? <Badge label={`Goal ${me.data.profile.dailyGoal}/day`} /> : null}
          </Inline>
        </Card>
      )}
      {stats.data ? (
        <Card>
          <AppText variant="heading">Progress</AppText>
          <Stack gap={1}>
            <AppText>Current streak: {count(stats.data.currentStreak, "day")}</AppText>
            <AppText>Longest streak: {count(stats.data.longestStreak, "day")}</AppText>
            <AppText>Flashcards due: {stats.data.dueCount}</AppText>
          </Stack>
        </Card>
      ) : null}
      <Stack gap={2}>
        <Button label="Reading profile" variant="secondary" onPress={() => router.push("/settings/profile")} />
        <Button label="Reminders" variant="secondary" onPress={() => router.push("/settings/reminders")} />
        <Button label="Assignments" variant="secondary" onPress={() => router.push("/assignments")} />
      </Stack>
      <Button
        label="Sign out"
        variant="danger"
        loading={signingOut}
        onPress={() => {
          setSigningOut(true);
          void signOut().finally(() => setSigningOut(false));
        }}
      />
      <Button label="Delete account" variant="ghost" loading={deleteAccount.isPending} onPress={confirmDelete} />
      {deleteAccount.isError ? <AppText tone="danger">{errorMessage(deleteAccount.error, "Could not delete your account.")}</AppText> : null}
      <AppText variant="caption" muted>
        Connected to {API_BASE_URL}
      </AppText>
    </Screen>
  );
}
