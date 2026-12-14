import { Switch } from "react-native";
import { Stack as RouterStack } from "expo-router";
import { useReminderPreference, useUpdateReminderPreference } from "@/api/account";
import { deviceTimezone } from "@/lib/local-date";
import { ChoiceChips } from "@/ui/ChoiceChips";
import { AppText, Card, ErrorState, Inline, LoadingState, Screen, Stack, errorMessage } from "@/ui/primitives";
import { useTheme } from "@/ui/theme";

const HOURS = [7, 8, 12, 17, 19, 21] as const;

function hourLabel(hour: number): string {
  return new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, { hour: "numeric" });
}

/** When reading reminders are sent. Delivery is via browser notifications for now. */
export default function ReminderSettingsScreen() {
  const { palette } = useTheme();
  const preference = useReminderPreference();
  const update = useUpdateReminderPreference();
  const header = <RouterStack.Screen options={{ title: "Reminders" }} />;

  if (preference.isPending) return <Screen edges={[]}>{header}<LoadingState /></Screen>;
  if (preference.isError) {
    return (
      <Screen edges={[]}>
        {header}
        <ErrorState message={errorMessage(preference.error, "Could not load reminders.")} onRetry={() => void preference.refetch()} />
      </Screen>
    );
  }
  const current = preference.data.preference;
  return (
    <Screen edges={["bottom"]}>
      {header}
      <Card>
        <Inline>
          <Stack gap={1} style={{ flex: 1 }}>
            <AppText variant="heading">Daily reading reminder</AppText>
            <AppText muted>A nudge when you have not read yet today.</AppText>
          </Stack>
          <Switch
            accessibilityLabel="Daily reading reminder"
            value={current.enabled}
            disabled={update.isPending}
            trackColor={{ true: palette.primary }}
            onValueChange={(enabled) => update.mutate({ enabled, timezone: deviceTimezone() })}
          />
        </Inline>
      </Card>
      {current.enabled ? (
        <Stack gap={2}>
          <AppText variant="heading">Remind me at</AppText>
          <ChoiceChips
            label="Reminder time"
            options={HOURS.map((hour) => ({ value: hour, label: hourLabel(hour) }))}
            selected={current.preferredHour === null ? [] : [current.preferredHour]}
            onToggle={(preferredHour) => update.mutate({ preferredHour, timezone: deviceTimezone() })}
          />
        </Stack>
      ) : null}
      {update.isError ? <AppText tone="danger">{errorMessage(update.error, "Could not save reminders.")}</AppText> : null}
      <AppText variant="caption" muted>
        Reminders arrive as notifications in browsers where you have turned them on in ReadWise. App notifications are not available yet.
      </AppText>
    </Screen>
  );
}
