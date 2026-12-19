"use client";

import { endpoints } from "@readwise/contracts";
import { api } from "@/lib/api/web-client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import ConfirmAction from "@/components/ui/ConfirmAction";
import { useAdminAction } from "@/hooks/useAdminAction";

type BusyAction = "revoke" | "export" | "repair" | "resend";
type SupportAction = "revoke_sessions" | "export" | "repair" | "resend_help";
type SupportResponse = Awaited<ReturnType<typeof postSupport>>;

function postSupport(memberId: string, action: SupportAction) {
  return api.call(endpoints.adminMemberSupport, { params: { id: memberId }, body: { action } });
}

function downloadMemberExport(memberId: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `member-${memberId}-export.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** What "Resend sign-in help" did, by the server's `reason`. */
const SIGN_IN_HELP_MESSAGES: Record<string, string> = {
  password_reset_sent: "A password-reset link was emailed to the member (valid for one hour).",
  no_password: "This member has no password; they sign in with Google or Microsoft, so there is nothing to reset.",
  email_not_configured: "Email delivery is not configured in this deployment; nothing was sent and the request was logged.",
};

/**
 * Client controls for the admin member-support actions (RW-053): revoke all
 * sessions, export the member's data, trigger an enrichment repair, and resend
 * sign-in help. Each POSTs to `/api/v1/admin/members/[id]/support`; destructive
 * actions use the inline confirm pattern. Disabled when acting on yourself
 * where it would be unsafe (session revoke).
 */
export default function AdminMemberSupportActions({
  memberId,
  isSelf,
}: {
  memberId: string;
  isSelf: boolean;
}) {
  const { busy, error, run } = useAdminAction<BusyAction>();
  const [message, setMessage] = useState<string | null>(null);

  async function postSupportAction(
    action: SupportAction,
    busyKey: BusyAction,
    skipRefresh = false,
  ): Promise<SupportResponse | null> {
    setMessage(null);
    let result: SupportResponse | null = null;
    await run(
      busyKey,
      async () => {
        result = await postSupport(memberId, action);
      },
      { skipRefresh, errorFallback: "Action failed" },
    );
    return result;
  }

  async function revoke() {
    const data = await postSupportAction("revoke_sessions", "revoke");
    if (data?.action === "revoke_sessions") {
      setMessage(`Revoked ${data.revoked} session(s).`);
    }
  }

  async function exportData() {
    const data = await postSupportAction("export", "export", true);
    if (data?.action === "export" && data.data) {
      downloadMemberExport(memberId, data.data);
      setMessage("Export downloaded.");
    }
  }

  async function repair() {
    const data = await postSupportAction("repair", "repair");
    if (data?.action === "repair") {
      setMessage(`Repair queued: ${data.enqueued} job(s) across ${data.articleCount} article(s).`);
    }
  }

  async function resend() {
    const data = await postSupportAction("resend_help", "resend", true);
    if (data?.action === "resend_help") {
      setMessage(SIGN_IN_HELP_MESSAGES[data.reason] ?? SIGN_IN_HELP_MESSAGES.email_not_configured);
    }
  }

  return (
    <div className="stack">
      <div className="flex flex-wrap gap-[var(--space-2)] items-center">
        <ConfirmAction
          triggerLabel="Revoke sessions"
          triggerVariant="danger-ghost"
          confirmVariant="danger"
          confirmLabel="Revoke all sessions"
          confirmMessage="Sign this member out of all devices? They will need to sign in again."
          onConfirm={revoke}
          loading={busy === "revoke"}
          disabled={isSelf || busy !== null}
          disabledTitle={isSelf ? "You cannot revoke your own sessions here" : undefined}
        />

        <Button
          variant="outline"
          size="sm"
          loading={busy === "export"}
          disabled={busy !== null}
          onClick={exportData}
        >
          Export data
        </Button>

        <ConfirmAction
          triggerLabel="Repair content"
          triggerVariant="secondary"
          confirmVariant="primary"
          confirmLabel="Queue repair"
          confirmMessage="Re-enqueue missing AI enrichment for this member's imported articles? User study data is never touched."
          onConfirm={repair}
          loading={busy === "repair"}
          disabled={busy !== null}
        />

        <Button
          variant="outline"
          size="sm"
          loading={busy === "resend"}
          disabled={busy !== null}
          onClick={resend}
        >
          Resend sign-in help
        </Button>
      </div>

      {message && (
        <p className="text-[length:var(--text-sm)] text-text-muted" style={{ margin: 0 }}>
          {message}
        </p>
      )}
      {error && (
        <p className="text-danger-text text-[length:var(--text-sm)]" style={{ margin: 0 }}>
          {error}
        </p>
      )}
    </div>
  );
}
