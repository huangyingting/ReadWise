"use client";

import { endpoints } from "@readwise/contracts";
import { api } from "@/lib/api/web-client";
import { Select } from "@/components/ui/Select";
import ConfirmAction from "@/components/ui/ConfirmAction";
import { useAdminAction } from "@/hooks/useAdminAction";
import { ACTIVE_ROLES, type ActiveRole } from "@/lib/access/rbac";

interface AdminMemberActionsProps {
  memberId: string;
  role: ActiveRole;
  isSelf: boolean;
}

const ROLE_OPTIONS = ACTIVE_ROLES;
const selfRemovalTitle = "You cannot remove your own account";

export default function AdminMemberActions({
  memberId,
  role,
  isSelf,
}: AdminMemberActionsProps) {
  const { busy, error, run } = useAdminAction<"role" | "delete">();
  const actionsDisabled = busy !== null || isSelf;
  const removeDisabledTitle = isSelf ? selfRemovalTitle : undefined;

  function updateRole(nextRole: string) {
    return run("role", async () => {
      await api.call(endpoints.adminUpdateMemberRole, {
        params: { id: memberId },
        body: { role: nextRole as ActiveRole },
      });
    });
  }

  function removeMember() {
    return run("delete", async () => {
      await api.call(endpoints.adminDeleteMember, { params: { id: memberId } });
    });
  }

  return (
    <div className="admin-actions">
      <div className="admin-actions-row">
        <div className="w-auto">
          <Select
            selectSize="sm"
            className="w-auto"
            aria-label="Member role"
            value={role}
            disabled={actionsDisabled}
            onChange={(e) => updateRole(e.target.value)}
          >
            {ROLE_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </div>
        <ConfirmAction
          triggerLabel="Remove"
          triggerVariant="danger-ghost"
          confirmVariant="danger"
          confirmLabel="Confirm remove"
          confirmMessage="Permanently remove this member and all of their progress, saved words and sessions? This cannot be undone."
          onConfirm={removeMember}
          loading={busy === "delete"}
          disabled={isSelf || busy === "role"}
          disabledTitle={removeDisabledTitle}
        />
      </div>

      {error && (
        <p
          className="text-danger-text text-[length:var(--text-sm)]"
          style={{ margin: 0 }}
        >
          {error}
        </p>
      )}
    </div>
  );
}
