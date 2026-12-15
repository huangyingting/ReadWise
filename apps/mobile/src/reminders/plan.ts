/**
 * When to remind the learner on this device. Mirrors the server's web-push
 * rules (`apps/web/src/lib/push/reminder-preferences.ts`): the preferred hour,
 * nothing inside quiet hours, and nothing on a day the learner already read.
 */
import type { ReminderPreference } from "@readwise/contracts";

/** Used when the learner has not picked a time (the server then sends at any hour). */
export const DEFAULT_REMINDER_HOUR = 19;
/** Days scheduled ahead; the plan is refreshed whenever the app opens or the learner reads. */
export const REMINDER_DAYS_AHEAD = 7;

export function isWithinQuietHours(hour: number, start: number | null, end: number | null): boolean {
  if (start == null || end == null || start === end) return false;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

/** The hour to remind at, or null when no reminder should be scheduled. */
export function reminderHour(preference: Pick<ReminderPreference, "enabled" | "preferredHour" | "quietHoursStart" | "quietHoursEnd">): number | null {
  if (!preference.enabled) return null;
  const hour = preference.preferredHour ?? DEFAULT_REMINDER_HOUR;
  return isWithinQuietHours(hour, preference.quietHoursStart, preference.quietHoursEnd) ? null : hour;
}

/**
 * The next reminder times in the device's local time: one per day at `hour`,
 * starting today unless the hour has passed or the learner already read today.
 */
export function planReminderTimes(input: { hour: number | null; now: Date; readToday: boolean; days?: number }): Date[] {
  if (input.hour === null) return [];
  const times: Date[] = [];
  for (let day = 0; day < (input.days ?? REMINDER_DAYS_AHEAD); day++) {
    const at = new Date(input.now.getFullYear(), input.now.getMonth(), input.now.getDate() + day, input.hour, 0, 0, 0);
    if (day === 0 && (input.readToday || at <= input.now)) continue;
    times.push(at);
  }
  return times;
}
