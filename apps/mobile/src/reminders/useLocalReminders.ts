/**
 * Keeps this device's reading reminders in step with the learner's reminder
 * preference: re-plans when the preference changes, when the learner reads
 * today, and when the app comes back to the foreground on a new day. A tap on
 * a reminder opens the Today tab.
 */
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { router } from "expo-router";
import * as Notifications from "expo-notifications";
import { useReminderPreference } from "@/api/account";
import { useStats } from "@/api/queries";
import { localDate } from "@/lib/local-date";
import { REMINDER_KIND, configureForegroundReminders, scheduleReminders } from "./local-reminders";
import { planReminderTimes, reminderHour } from "./plan";

configureForegroundReminders();

export function useLocalReminders() {
  const preference = useReminderPreference();
  const stats = useStats();
  const [day, setDay] = useState(localDate);
  const pref = preference.data?.preference;
  const hour = pref ? reminderHour(pref) : undefined;
  const statsLoaded = stats.data !== undefined;
  const readToday = (stats.data?.todayProgress ?? 0) > 0;

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setDay(localDate());
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (hour === undefined || !statsLoaded) return;
    void scheduleReminders(planReminderTimes({ hour, now: new Date(), readToday })).catch(() => {});
  }, [hour, readToday, statsLoaded, day]);

  const response = Notifications.useLastNotificationResponse();
  const tappedId = response?.notification.request.content.data?.kind === REMINDER_KIND ? response.notification.request.identifier : null;
  useEffect(() => {
    if (tappedId) router.navigate("/");
  }, [tappedId]);
}
