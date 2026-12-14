"use client";

import { endpoints } from "@readwise/contracts";
import { api } from "@/lib/api/web-client";
import { useState } from "react";
import { useMutation } from "@/hooks/useMutation";
import ConfirmAction from "@/components/ui/ConfirmAction";
import { ActionOutcome } from "./ActionOutcome";

interface RemindStudentsButtonProps {
  assignmentId: string;
  assignmentTitle: string;
  pendingCount: number; // students not yet completed (inProgress + notStarted)
}

export default function RemindStudentsButton({
  assignmentId,
  assignmentTitle,
  pendingCount,
}: RemindStudentsButtonProps) {
  const { busy, error, run } = useMutation("Failed to send reminders");
  const [summary, setSummary] = useState<string | null>(null);

  async function remind() {
    await run(async () => {
      const { result } = await api.call(endpoints.remindStudents, { params: { id: assignmentId } });
      setSummary(
        `Reminded ${result.notified} of ${result.total} student${result.total === 1 ? "" : "s"}.`,
      );
    });
  }

  return (
    <div className="flex flex-col items-end gap-[var(--space-1)]">
      <ConfirmAction
        triggerLabel="Remind"
        triggerAriaLabel={`Remind students about ${assignmentTitle}`}
        triggerVariant="outline"
        confirmVariant="primary"
        confirmLabel="Send reminders"
        confirmMessage={`Send a push reminder to the ${pendingCount} student${pendingCount === 1 ? "" : "s"} who haven't completed "${assignmentTitle}"? Students without notifications enabled are skipped.`}
        onConfirm={remind}
        loading={busy}
        disabled={busy || pendingCount === 0}
        className="!min-w-0"
      />
      <ActionOutcome summary={summary} error={error} />
    </div>
  );
}
