import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import * as Notifications from "expo-notifications";
import { REMINDER_KIND, requestReminderPermission, scheduleReminders } from "@/reminders/local-reminders";
import { DEFAULT_REMINDER_HOUR, isWithinQuietHours, planReminderTimes, reminderHour } from "@/reminders/plan";
import ReminderSettingsScreen from "@/app/settings/reminders";

jest.mock("expo-notifications", () => ({
  AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DATE: "date" },
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
  scheduleNotificationAsync: jest.fn(async () => "id"),
  setNotificationHandler: jest.fn(),
}));

jest.mock("expo-router", () => ({ Stack: { Screen: () => null } }));
jest.mock("react-native-safe-area-context", () => {
  const { View } = jest.requireActual("react-native");
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});

const mockUpdate = jest.fn();
const mockPreference = { enabled: false, preferredHour: null as number | null, quietHoursStart: null, quietHoursEnd: null, timezone: null };
jest.mock("@/api/account", () => ({
  useReminderPreference: () => ({ isPending: false, isError: false, data: { preference: mockPreference } }),
  useUpdateReminderPreference: () => ({ mutate: mockUpdate, isPending: false, isError: false }),
}));

const notifications = Notifications as jest.Mocked<typeof Notifications>;
const permission = (granted: boolean, canAskAgain = true) => ({ granted, canAskAgain, status: granted ? "granted" : "undetermined", expires: "never" }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(mockPreference, { enabled: false, preferredHour: null });
});

describe("plan", () => {
  const now = new Date(2026, 11, 15, 9, 30);

  test("uses the preferred hour, else the default, and nothing when off or in quiet hours", () => {
    const base = { enabled: true, preferredHour: 8, quietHoursStart: null, quietHoursEnd: null };
    expect(reminderHour(base)).toBe(8);
    expect(reminderHour({ ...base, preferredHour: null })).toBe(DEFAULT_REMINDER_HOUR);
    expect(reminderHour({ ...base, enabled: false })).toBeNull();
    expect(reminderHour({ ...base, preferredHour: 23, quietHoursStart: 22, quietHoursEnd: 7 })).toBeNull();
    expect(isWithinQuietHours(12, 22, 7)).toBe(false);
    expect(isWithinQuietHours(3, 1, 5)).toBe(true);
    expect(isWithinQuietHours(3, 4, 4)).toBe(false);
  });

  test("schedules one reminder a day, starting today when the hour is still ahead", () => {
    const times = planReminderTimes({ hour: 19, now, readToday: false, days: 3 });
    expect(times.map((t) => [t.getDate(), t.getHours()])).toEqual([[15, 19], [16, 19], [17, 19]]);
  });

  test("skips today once the learner has read, or when the hour has passed", () => {
    expect(planReminderTimes({ hour: 19, now, readToday: true, days: 2 }).map((t) => t.getDate())).toEqual([16]);
    expect(planReminderTimes({ hour: 8, now, readToday: false, days: 2 }).map((t) => t.getDate())).toEqual([16]);
    expect(planReminderTimes({ hour: null, now, readToday: false })).toEqual([]);
  });
});

describe("local reminders", () => {
  test("replace only this app's reminders, scheduling with permission", async () => {
    notifications.getAllScheduledNotificationsAsync.mockResolvedValue([
      { identifier: "ours", content: { data: { kind: REMINDER_KIND } } },
      { identifier: "other", content: { data: { kind: "else" } } },
    ] as never);
    notifications.getPermissionsAsync.mockResolvedValue(permission(true));
    const at = new Date(2026, 11, 16, 19);
    await scheduleReminders([at]);
    expect(notifications.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(1);
    expect(notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith("ours");
    expect(notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({ trigger: { type: "date", date: at, channelId: "reading-reminders" }, content: expect.objectContaining({ data: { kind: REMINDER_KIND } }) }),
    );
  });

  test("schedule nothing without permission", async () => {
    notifications.getPermissionsAsync.mockResolvedValue(permission(false));
    await scheduleReminders([new Date(2026, 11, 16, 19)]);
    expect(notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  test("ask for permission only when it can still be asked", async () => {
    notifications.getPermissionsAsync.mockResolvedValue(permission(false, false));
    await expect(requestReminderPermission()).resolves.toBe("denied");
    expect(notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    notifications.getPermissionsAsync.mockResolvedValue(permission(false, true));
    notifications.requestPermissionsAsync.mockResolvedValue(permission(true));
    await expect(requestReminderPermission()).resolves.toBe("granted");
    expect(notifications.setNotificationChannelAsync).toHaveBeenCalled();
  });
});

describe("Reminders screen", () => {
  test("turning reminders on asks for permission and saves the preference", async () => {
    notifications.getPermissionsAsync.mockResolvedValue(permission(false, true));
    notifications.requestPermissionsAsync.mockResolvedValue(permission(true));
    await render(<ReminderSettingsScreen />);
    await fireEvent(screen.getByLabelText("Daily reading reminder"), "valueChange", true);
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ enabled: true })));
    expect(notifications.requestPermissionsAsync).toHaveBeenCalled();
  });

  test("explains when notifications are off for the app", async () => {
    Object.assign(mockPreference, { enabled: true });
    notifications.getPermissionsAsync.mockResolvedValue(permission(false, false));
    await render(<ReminderSettingsScreen />);
    expect(await screen.findByRole("button", { name: "Open settings" })).toBeOnTheScreen();
    expect(screen.getByText(/this phone reminds you at/)).toBeOnTheScreen();
  });
});
