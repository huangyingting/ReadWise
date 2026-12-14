import { endpoints, type REPORT_REASONS } from "@readwise/contracts";
import { api } from "@/lib/api/web-client";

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

export type ArticleReportReason = (typeof REPORT_REASONS)[number];

/** Learner-facing wording for each report reason, in display order. */
export const ARTICLE_REPORT_REASON_OPTIONS: readonly { value: ArticleReportReason; label: string }[] = [
  { value: "EXTRACTION_BROKEN", label: "Text is broken or missing" },
  { value: "WRONG_LEVEL", label: "Wrong reading level" },
  { value: "INACCURATE_AI", label: "Wrong translation, definition, or quiz" },
  { value: "UNSAFE_CONTENT", label: "Unsafe or inappropriate content" },
  { value: "CLASSROOM_CONCERN", label: "Not suitable for a class" },
  { value: "RIGHTS_COPYRIGHT", label: "Copyright or rights problem" },
  { value: "OTHER", label: "Something else" },
];

/** Longest optional note a learner can attach (the contract's limit). */
export const ARTICLE_REPORT_NOTE_MAX = 500;

/**
 * A learner reports a problem with an article. The note is trimmed and sent
 * only when non-empty; the server stores no article or selected text.
 */
export function submitArticleReport(articleId: string, reason: ArticleReportReason, note: string) {
  const trimmed = note.trim();
  return api.call(endpoints.reportContent, {
    body: { articleId, reason, ...(trimmed ? { note: trimmed } : {}) },
  });
}
