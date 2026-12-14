import { endpoints } from "@readwise/contracts";
import { api } from "@/lib/api-v1/web-client";

/** The two terminal statuses a moderator can set from the Reports queue. */
export type TerminalReportStatus = "RESOLVED" | "DISMISSED";

/**
 * Resolve or dismiss a content report via the audited PATCH endpoint. The
 * calling island owns busy/error state and refreshes the server component on
 * success. Sends only the terminal `status` enum — never any report note,
 * article text, or other user-private content.
 */
export function submitReportStatus(reportId: string, status: TerminalReportStatus) {
  return api.call(endpoints.adminUpdateReport, { params: { id: reportId }, body: { status } });
}
