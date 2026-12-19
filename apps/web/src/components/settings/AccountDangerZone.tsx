"use client";

import { buildUrl, endpoints } from "@readwise/contracts";
import { api } from "@/lib/api/web-client";
import { useState } from "react";
import { signOut } from "next-auth/react";
import { clientErrorMessage } from "@/lib/api/client-fetch";
import ConfirmAction from "@/components/ui/ConfirmAction";
import { buttonVariants } from "@/components/ui/Button";
import {
  disableOfflineUserDataAccess,
  purgeOfflineUserData,
} from "@/lib/offline/sync-runtime";

const ACCOUNT_DELETION_ERROR = "Deletion failed";

export default function AccountDangerZone() {
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDelete() {
    setDeleteBusy(true);
    setDeleteError(null);
    let accountDeleted = false;
    try {
      await api.call(endpoints.deleteAccount, {});
      accountDeleted = true;
      // The server deletion is irreversible. Always end the invalid session,
      // while hiding any local data immediately if physical cleanup fails.
      disableOfflineUserDataAccess();
      try {
        await purgeOfflineUserData();
      } catch {
        // Access is already blocked; a later account activation retries purge.
      }
      await signOut({ callbackUrl: "/signin" });
    } catch (err) {
      setDeleteError(
        accountDeleted
          ? "The account was deleted, but sign-out did not finish. Reload this page."
          : clientErrorMessage(err, ACCOUNT_DELETION_ERROR),
      );
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-[var(--space-4)]">
      {/* ── Data export ── */}
      <div className="flex flex-col gap-[var(--space-2)]">
        <p className="text-text text-[length:var(--text-sm)] font-medium m-0">
          Export my data
        </p>
        <p className="text-text-muted text-[length:var(--text-sm)] m-0">
          Download a complete JSON archive of your profile, reading progress, saved words,
          highlights, quiz history, and more.
        </p>
        <div>
          <a
            href={buildUrl(endpoints.exportAccount, {})}
            download
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Download export
          </a>
        </div>
      </div>

      {/* ── Account deletion ── */}
      <div className="flex flex-col gap-[var(--space-2)] border-t border-border pt-[var(--space-4)]">
        <p className="text-danger-text text-[length:var(--text-sm)] font-medium m-0">
          Delete account
        </p>
        <p className="text-text-muted text-[length:var(--text-sm)] m-0">
          Permanently delete your account and all associated data. This action{" "}
          <strong>cannot be undone</strong>. Your reading progress, saved words,
          highlights, and profile will be erased immediately.
        </p>

        {deleteError && (
          <p
            className="text-danger-text text-[length:var(--text-sm)] m-0"
            role="alert"
          >
            {deleteError}
          </p>
        )}

        <div>
          <ConfirmAction
            triggerLabel="Delete my account"
            triggerVariant="danger"
            size="sm"
            confirmMessage={
              <span>
                Are you sure? This will <strong>permanently delete</strong> your account
                and all your data. There is no way to recover it.
              </span>
            }
            confirmKeyword="DELETE"
            confirmLabel="Yes, delete my account"
            cancelLabel="Cancel"
            confirmVariant="danger"
            onConfirm={handleDelete}
            loading={deleteBusy}
          />
        </div>
      </div>
    </div>
  );
}
