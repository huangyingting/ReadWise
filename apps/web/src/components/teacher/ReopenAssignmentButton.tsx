"use client";

import { endpoints } from "@readwise/contracts";
import { api } from "@/lib/api/web-client";
import { useState } from "react";
import { useMutation } from "@/hooks/useMutation";
import ConfirmAction from "@/components/ui/ConfirmAction";
import { ActionOutcome } from "./ActionOutcome";

interface ReopenAssignmentButtonProps {
  assignmentId: string;
  assignmentTitle: string;
}

export default function ReopenAssignmentButton({
  assignmentId,
  assignmentTitle,
}: ReopenAssignmentButtonProps) {
  const { busy, error, run } = useMutation("Failed to re-open assignment");
  const [summary, setSummary] = useState<string | null>(null);

  async function reopen() {
    await run(async () => {
      const { result } = await api.call(endpoints.reopenAssignment, { params: { id: assignmentId } });
      setSummary(
        `Re-opened for ${result.reopened} student${result.reopened === 1 ? "" : "s"}.`,
      );
    }, { refreshOnSuccess: true });
  }

  return (
    <div className="flex flex-col items-end gap-[var(--space-1)]">
      <ConfirmAction
        triggerLabel="Re-open"
        triggerAriaLabel={`Re-open assignment ${assignmentTitle}`}
        triggerVariant="outline"
        confirmVariant="primary"
        confirmLabel="Re-open assignment"
        confirmMessage="Re-open this assignment? Completed students will need to complete it again."
        onConfirm={reopen}
        loading={busy}
        disabled={busy}
        className="!min-w-0"
      />
      <ActionOutcome summary={summary} error={error} />
    </div>
  );
}
