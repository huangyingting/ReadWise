import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { summarizeAiUsage } from "@/lib/ai/usage-summary";
import { getAiBudgetStatus } from "@/lib/ai";

const MS_PER_HOUR = 3_600_000;

/** Current-window AI budget status plus a ledger summary over the last `hours`. */
export const GET = defineV1Route(endpoints.adminGetAiUsage, async ({ query }) => {
  const since = new Date(Date.now() - query.hours * MS_PER_HOUR);
  const [budget, usage] = await Promise.all([getAiBudgetStatus(), summarizeAiUsage({ since })]);
  return { budget, usage, usageSinceHours: query.hours };
});
