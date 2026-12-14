"use client";

import { endpoints } from "@readwise/contracts";
import { api } from "@/lib/api-v1/web-client";
import { useState, type FormEvent } from "react";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Field } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { useMutation } from "@/hooks/useMutation";
import AssignmentAudienceSelector from "./AssignmentAudienceSelector";
import { buildUpdatePayload, type AssignmentAudience } from "./editAssignmentPayload";
import { TeacherFormShell } from "./TeacherFormShell";
import { WRITE_PROMPT_MAX_LENGTH } from "@/lib/classroom/writing-rubric";
import ReadingLevelLockField from "./ReadingLevelLockField";
import type { ReadingLevelKey } from "@/lib/article-levels/levels";

interface EditAssignmentFormProps {
  assignmentId: string;
  assignmentTitle: string;
  /** ISO date string (or null) for the current due date. */
  initialDueDate: string | null;
  initialInstructions: string | null;
  /** Write Prompt override (issue 1305). */
  initialWritePrompt: string | null;
  initialTitle: string | null;
  initialPoints: number | null;
  initialWholeClass: boolean;
  initialTargetIds: string[];
  students: { id: string; label: string }[];
  /** Reading level lock (issue 1303). */
  initialLockedLevelKey?: string | null;
  /** Levels the article can be read at; empty hides the lock field. */
  levelOptions?: ReadingLevelKey[];
}

const TITLE_MAX_LENGTH = 200;
const INSTRUCTIONS_MAX_LENGTH = 2000;

/** Turns an ISO timestamp into the `yyyy-mm-dd` value a date input expects. */
function toDateInputValue(iso: string | null): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

/**
 * Lets a teacher edit an assignment's due date and instructions (RW-061).
 * PATCHes `/api/v1/assignments/[id]`; the server re-checks classroom-manage
 * capability. Kept read-first: collapsed behind an "Edit" toggle.
 */
export default function EditAssignmentForm({
  assignmentId,
  assignmentTitle,
  initialDueDate,
  initialInstructions,
  initialWritePrompt,
  initialTitle,
  initialPoints,
  initialWholeClass,
  initialTargetIds,
  students,
  initialLockedLevelKey = null,
  levelOptions = [],
}: EditAssignmentFormProps) {
  const [open, setOpen] = useState(false);
  const [dueDate, setDueDate] = useState(toDateInputValue(initialDueDate));
  const [instructions, setInstructions] = useState(initialInstructions ?? "");
  const [writePrompt, setWritePrompt] = useState(initialWritePrompt ?? "");
  const [title, setTitle] = useState(initialTitle ?? "");
  const [points, setPoints] = useState(initialPoints == null ? "" : String(initialPoints));
  const [audience, setAudience] = useState<AssignmentAudience>(
    initialWholeClass ? "class" : "students",
  );
  const [targetIds, setTargetIds] = useState<string[]>([...initialTargetIds]);
  const [audienceDirty, setAudienceDirty] = useState(false);
  const [lockedLevelKey, setLockedLevelKey] = useState(initialLockedLevelKey ?? "");
  const { busy, error, run } = useMutation("Failed to update assignment");

  function resetDraft() {
    setDueDate(toDateInputValue(initialDueDate));
    setInstructions(initialInstructions ?? "");
    setWritePrompt(initialWritePrompt ?? "");
    setTitle(initialTitle ?? "");
    setPoints(initialPoints == null ? "" : String(initialPoints));
    setAudience(initialWholeClass ? "class" : "students");
    setTargetIds([...initialTargetIds]);
    setAudienceDirty(false);
    setLockedLevelKey(initialLockedLevelKey ?? "");
  }

  function changeAudience(nextAudience: AssignmentAudience) {
    setAudience(nextAudience);
    setAudienceDirty(true);
  }

  function toggleTarget(studentId: string) {
    setAudienceDirty(true);
    setTargetIds((current) =>
      current.includes(studentId)
        ? current.filter((id) => id !== studentId)
        : [...current, studentId],
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (audienceDirty && audience === "students" && targetIds.length === 0) return;
    await run(async () => {
      await api.call(endpoints.updateAssignment, {
        params: { id: assignmentId },
        body: buildUpdatePayload({
          dueDate,
          instructions,
          writePrompt,
          title,
          points,
          audienceDirty,
          audience,
          targetIds,
          ...(levelOptions.length > 0 ? { lockedLevelKey } : {}),
        }),
      });
      setOpen(false);
    }, { refreshOnSuccess: true });
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={`Edit assignment ${assignmentTitle}`}
        onClick={() => {
          resetDraft();
          setOpen(true);
        }}
      >
        Edit
      </Button>
    );
  }

  return (
    <TeacherFormShell
      onSubmit={submit}
      busy={busy}
      canSubmit
      submitLabel="Save changes"
      busyLabel="Saving…"
    >
      <Field label="Title (optional)">
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={assignmentTitle}
          maxLength={TITLE_MAX_LENGTH}
        />
      </Field>
      <Field label="Points (optional)">
        <Input
          type="number"
          min={0}
          max={10000}
          step={1}
          value={points}
          onChange={(e) => setPoints(e.target.value)}
        />
      </Field>
      <Field label="Due date (optional)" error={error ?? undefined}>
        <Input
          type="date"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
        />
      </Field>
      <Field label="Assign to">
        <AssignmentAudienceSelector
          students={students}
          audience={audience}
          onAudienceChange={changeAudience}
          targetIds={targetIds}
          onToggleTarget={toggleTarget}
        />
      </Field>
      <ReadingLevelLockField levelOptions={levelOptions} value={lockedLevelKey} onChange={setLockedLevelKey} />
      <Field label="Instructions (optional)">
        <Textarea
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="What should students focus on?"
          rows={3}
          maxLength={INSTRUCTIONS_MAX_LENGTH}
        />
      </Field>
      <Field label="Write prompt (optional)" hint="Leave blank to use the article's default prompt.">
        <Textarea
          value={writePrompt}
          onChange={(e) => setWritePrompt(e.target.value)}
          placeholder="What argument does the author make, and how convincing is the evidence?"
          rows={3}
          maxLength={WRITE_PROMPT_MAX_LENGTH}
        />
      </Field>
      <div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            resetDraft();
            setOpen(false);
          }}
        >
          Cancel
        </Button>
      </div>
    </TeacherFormShell>
  );
}
