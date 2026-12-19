import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import {
  getReminderPreference,
  upsertReminderPreference,
  validateReminderPreference,
} from "@/lib/push/reminder-preferences";

export const GET = defineV1Route(endpoints.getReminderPreference, async ({ session }) => ({
  preference: await getReminderPreference(session.user.id),
}));

/** Hours, quiet-hour pairing, and timezone are validated by the reminder domain. */
export const PUT = defineV1Route(endpoints.updateReminderPreference, async ({ body, session }) => {
  const parsed = validateReminderPreference(body);
  if (!parsed.ok) throw new ApiError(400, parsed.error);
  return { preference: await upsertReminderPreference(session.user.id, parsed.value) };
});
