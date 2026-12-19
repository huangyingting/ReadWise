"use client";

/**
 * ReportArticleProblem — a "Report a problem" control at the end of the reader
 * article. Opens an inline form (reason + optional note) that posts to
 * POST /api/v1/reports; reports land in the admin Reports queue. A repeat
 * report for the same reason within an hour is refused by the server, and its
 * message is shown inline.
 */

import { useState, type SubmitEvent } from "react";
import { Flag } from "lucide-react";
import { useMutation } from "@/hooks/useMutation";
import { Button, Field, FormActions, Notice, Select, Textarea } from "@/components/ui";
import {
  ARTICLE_REPORT_NOTE_MAX,
  ARTICLE_REPORT_REASON_OPTIONS,
  submitArticleReport,
  type ArticleReportReason,
} from "@/lib/moderation/report-actions";

const REPORT_ERROR_MESSAGE = "Couldn't send your report — please try again.";

export default function ReportArticleProblem({ articleId }: { articleId: string }) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [reason, setReason] = useState<ArticleReportReason>(ARTICLE_REPORT_REASON_OPTIONS[0].value);
  const [note, setNote] = useState("");
  const { busy, error, clearError, run } = useMutation(REPORT_ERROR_MESSAGE);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(() => submitArticleReport(articleId, reason, note), {
      onSuccess: () => {
        setSent(true);
        setOpen(false);
        setNote("");
      },
    });
  }

  function handleCancel() {
    clearError();
    setOpen(false);
  }

  return (
    <section className="reader-report-problem" aria-label="Report a problem with this article">
      {sent ? (
        <Notice tone="success">Thanks — your report was sent to the ReadWise team.</Notice>
      ) : open ? (
        <form onSubmit={handleSubmit} className="flex flex-col gap-[var(--space-3)]">
          <Field label="What's wrong with this article?">
            <Select
              value={reason}
              onChange={(event) => setReason(event.currentTarget.value as ArticleReportReason)}
              disabled={busy}
            >
              {ARTICLE_REPORT_REASON_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Details (optional)" hint="Don't include personal information.">
            <Textarea
              value={note}
              onChange={(event) => setNote(event.currentTarget.value)}
              maxLength={ARTICLE_REPORT_NOTE_MAX}
              rows={3}
              disabled={busy}
            />
          </Field>
          {error ? (
            <p role="alert" className="m-0 text-[length:var(--text-sm)] text-danger-text">
              {error}
            </p>
          ) : null}
          <FormActions density="reader">
            <Button type="button" variant="ghost" size="sm" onClick={handleCancel} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? "Sending…" : "Send report"}
            </Button>
          </FormActions>
        </form>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setOpen(true)}
          leadingIcon={<Flag size={14} aria-hidden />}
          className="text-text-muted hover:text-text"
        >
          Report a problem
        </Button>
      )}
    </section>
  );
}
