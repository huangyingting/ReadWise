import { Stack as RouterStack, router, useLocalSearchParams } from "expo-router";
import { isCefrLevel } from "@readwise/contracts";
import { useSaveProfile } from "@/api/account";
import { AppText, Screen, errorMessage } from "@/ui/primitives";
import { ProfileForm } from "@/ui/ProfileForm";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

export default function OnboardingScreen() {
  const params = useLocalSearchParams<{ level?: string }>();
  const save = useSaveProfile("onboarding");
  const suggested = isCefrLevel(params.level) ? params.level : null;

  return (
    <Screen>
      <RouterStack.Screen options={{ headerShown: false }} />
      <AppText variant="title">Welcome to ReadWise</AppText>
      <AppText muted>Tell us a little about you so we can pick articles at the right level.</AppText>
      <ProfileForm
        key={suggested ?? "none"}
        initial={{ level: suggested, topics: [], dailyGoal: 2 }}
        submitLabel="Start reading"
        saving={save.isPending}
        error={save.isError ? errorMessage(save.error, "Could not save your profile.") : null}
        onPlacement={() => router.push("/placement")}
        onSubmit={(value) =>
          save.mutate(
            { englishLevel: value.level, topics: value.topics, dailyGoal: value.dailyGoal },
            { onSuccess: () => router.replace("/") },
          )
        }
      />
    </Screen>
  );
}
