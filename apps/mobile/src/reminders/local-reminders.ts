/**
 * Daily reading reminders as local notifications on this device
 * (`expo-notifications`). No push token or server delivery is involved.
 */
import { Linking } from "react-native";
import * as Notifications from "expo-notifications";

const CHANNEL_ID = "reading-reminders";
/** Marks our scheduled notifications so a re-sync replaces only them. */
export const REMINDER_KIND = "daily-reading-reminder";

const CONTENT = {
  title: "Your Today session is ready 📅",
  body: "One article and a quick word review keep your streak going.",
  data: { kind: REMINDER_KIND },
};

/** Android needs a channel before it can show (or ask permission for) notifications. */
async function ensureChannel(): Promise<void> {
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: "Reading reminders",
    // The enum is re-exported with `export *`, which eslint-plugin-import cannot follow; tsc checks it.
    // eslint-disable-next-line import/namespace
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

export type ReminderPermission = "granted" | "denied" | "undetermined";

function toPermission(settings: Notifications.NotificationPermissionsStatus): ReminderPermission {
  if (settings.granted) return "granted";
  return settings.canAskAgain ? "undetermined" : "denied";
}

export async function getReminderPermission(): Promise<ReminderPermission> {
  return toPermission(await Notifications.getPermissionsAsync());
}

/** Asks for permission when it has not been refused for good. */
export async function requestReminderPermission(): Promise<ReminderPermission> {
  await ensureChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || !current.canAskAgain) return toPermission(current);
  return toPermission(await Notifications.requestPermissionsAsync());
}

export function openNotificationSettings(): void {
  void Linking.openSettings();
}

/** Replaces this app's scheduled reminders with `times` (nothing is scheduled without permission). */
export async function scheduleReminders(times: Date[]): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((request) => request.content.data?.kind === REMINDER_KIND)
      .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier)),
  );
  if (times.length === 0 || (await getReminderPermission()) !== "granted") return;
  await ensureChannel();
  for (const date of times) {
    await Notifications.scheduleNotificationAsync({
      content: CONTENT,
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: CHANNEL_ID },
    });
  }
}

/** Show reminders that arrive while the app is open. */
export function configureForegroundReminders(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
}
