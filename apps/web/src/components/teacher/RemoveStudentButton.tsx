"use client";

import { endpoints } from "@readwise/contracts";
import { api } from "@/lib/api/web-client";
import { useState } from "react";
import { useMutation } from "@/hooks/useMutation";
import ConfirmAction from "@/components/ui/ConfirmAction";

interface RemoveStudentButtonProps {
  classroomId: string;
  studentId: string;
  studentLabel: string;
}

export default function RemoveStudentButton({
  classroomId,
  studentId,
  studentLabel,
}: RemoveStudentButtonProps) {
  const [removed, setRemoved] = useState(false);
  const { busy, error, run } = useMutation("Failed to remove student");

  async function removeStudent() {
    await run(async () => {
      await api.call(endpoints.removeClassroomMember, { params: { id: classroomId, userId: studentId } });
      setRemoved(true);
    }, { refreshOnSuccess: true });
  }

  if (removed) return null;

  return (
    <div className="flex flex-col items-end gap-[var(--space-1)]">
      <ConfirmAction
        triggerLabel="Remove"
        triggerAriaLabel={`Remove ${studentLabel}`}
        triggerVariant="danger-ghost"
        confirmVariant="danger"
        confirmLabel="Confirm remove"
        confirmMessage={`Remove ${studentLabel} from this classroom?`}
        onConfirm={removeStudent}
        loading={busy}
        disabled={busy}
        className="!min-w-0"
      />
      {error ? (
        <p role="alert" className="m-0 text-[length:var(--text-xs)] text-danger-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}
