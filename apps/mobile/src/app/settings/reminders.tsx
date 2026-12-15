import { useEffect, useState } from "react";
import { Switch } from "react-native";
import { Stack as RouterStack } from "expo-router";
import { useReminderPreference, useUpdateReminderPreference } from "@/api/account";
import { deviceTimezone } from "@/lib/local-date";
import {
  getReminderPermission,
  openNotificationSettings,
  requestReminderPermission,
  type ReminderPermission,
} from "@/reminders/local-reminders";
import { DEFAULT_REMINDER_HOUR } from "@/reminders/plan";
import { ChoiceChips } from "@/ui/ChoiceChips";
import { AppText, Button, Card, ErrorState, Inline, LoadingState, Screen, Stack, errorMessage } from "@/ui/primitives";
import { useTheme } from "@/ui/theme";

export { ErrorBoundary } from "@/ui/RecoveryScreen";

const HOURS = [7, 8, 12, 17, 19, 21] as const;

function hourLabel(hour: number): string {
  return new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, { hour: "numeric" });
}

/**
 * When reading reminders are sent: as notifications on this phone (scheduled
 * locally, see `src/reminders/`) and in browsers where web reminders are on.
 */
export default function ReminderSettingsScreen() {
  const { palette } = useTheme();
  const preference = useReminderPreference();
  const update = useUpdateReminderPreference();
  const [permission, setPermission] = useState<ReminderPermission | null>(null);

  useEffect(() => {
    void getReminderPermission()
      .then(setPermission)
      .catch(() => {});
  }, []);

  async function setEnabled(enabled: boolean) {
    if (enabled) setPermission(await requestReminderPermission().catch(() => "denied" as const));
    update.mutate({ enabled, timezone: deviceTimezone() });
  }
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
            onValueChange={(enabled) => void setEnabled(enabled)}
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
      {current.enabled && permission === "denied" ? (
        <Card>
          <AppText>Notifications are turned off for ReadWise on this phone, so reminders cannot appear here.</AppText>
          <Button label="Open settings" variant="secondary" onPress={openNotificationSettings} />
        </Card>
      ) : null}
      <AppText variant="caption" muted>
        Reminders appear on this phone, except on days you have already read, and in browsers where you turned them on in ReadWise.
        {current.enabled && current.preferredHour === null ? ` Without a time, this phone reminds you at ${hourLabel(DEFAULT_REMINDER_HOUR)}.` : ""}
      </AppText>
    </Screen>
  );
}
