import { Stack as RouterStack, router } from "expo-router";
import { useSaveProfile } from "@/api/account";
import { useMe } from "@/api/queries";
import { ErrorState, LoadingState, Screen, errorMessage } from "@/ui/primitives";
import { ProfileForm } from "@/ui/ProfileForm";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

export default function ProfileSettingsScreen() {
  const me = useMe();
  const save = useSaveProfile("update");
  const header = <RouterStack.Screen options={{ title: "Reading profile" }} />;

  if (me.isPending) return <Screen edges={[]}>{header}<LoadingState /></Screen>;
  if (me.isError) {
    return (
      <Screen edges={[]}>
        {header}
        <ErrorState message={errorMessage(me.error, "Could not load your profile.")} onRetry={() => void me.refetch()} />
      </Screen>
    );
  }
  const profile = me.data.profile;
  return (
    <Screen edges={["bottom"]}>
      {header}
      <ProfileForm
        initial={{ level: profile?.level ?? null, topics: profile?.topics ?? [], dailyGoal: profile?.dailyGoal ?? 2 }}
        submitLabel="Save"
        saving={save.isPending}
        error={save.isError ? errorMessage(save.error, "Could not save your profile.") : null}
        onSubmit={(value) =>
          save.mutate({ englishLevel: value.level, topics: value.topics, dailyGoal: value.dailyGoal }, { onSuccess: () => router.back() })
        }
      />
    </Screen>
  );
}
