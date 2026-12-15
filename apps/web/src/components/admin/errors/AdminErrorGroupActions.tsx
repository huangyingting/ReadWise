"use client";

import { endpoints, type ERROR_GROUP_STATUSES } from "@readwise/contracts";
import { api } from "@/lib/api/web-client";
import { Button } from "@/components/ui/Button";
import { useAdminAction } from "@/hooks/useAdminAction";

type ErrorGroupStatus = (typeof ERROR_GROUP_STATUSES)[number];

async function setStatus(groupId: string, status: ErrorGroupStatus): Promise<void> {
  await api.call(endpoints.adminUpdateErrorGroup, { params: { id: groupId }, body: { status } });
}

/**
 * Triage for one error group: an open group can be resolved (it reopens as a
 * regression if it happens again) or ignored; a resolved or ignored group can
 * be reopened. PATCHes `/api/v1/admin/errors/{id}` and refreshes the page.
 */
export default function AdminErrorGroupActions({ groupId, status }: { groupId: string; status: ErrorGroupStatus }) {
  const { busy, error, run } = useAdminAction<ErrorGroupStatus>();
  const update = (next: ErrorGroupStatus) => run(next, () => setStatus(groupId, next), { errorFallback: "Could not update the error group" });

  return (
    <div className="admin-actions">
      <div className="admin-actions-row">
        {status === "OPEN" ? (
          <>
            <Button variant="secondary" size="sm" loading={busy === "RESOLVED"} disabled={busy !== null} onClick={() => update("RESOLVED")}>
              Resolve
            </Button>
            <Button variant="outline" size="sm" loading={busy === "IGNORED"} disabled={busy !== null} onClick={() => update("IGNORED")}>
              Ignore
            </Button>
          </>
        ) : (
          <Button variant="outline" size="sm" loading={busy === "OPEN"} disabled={busy !== null} onClick={() => update("OPEN")}>
            Reopen
          </Button>
        )}
      </div>
      {error && (
        <p className="m-0 text-danger-text text-[length:var(--text-sm)]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
