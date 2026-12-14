"use client";

import { endpoints } from "@readwise/contracts";
import { api } from "@/lib/api-v1/web-client";
import { useState, type FormEvent } from "react";
import { Textarea } from "@/components/ui/Textarea";
import { Input } from "@/components/ui/Input";
import { Field } from "@/components/ui/Field";
import { useMutation } from "@/hooks/useMutation";
import { TeacherFormShell } from "./TeacherFormShell";

interface AssignmentFeedbackFormProps {
  assignmentId: string;
  studentId: string;
  initialFeedback: string | null;
  points?: number | null;
  initialPointsAwarded?: number | null;
  studentLabel?: string;
}

const FEEDBACK_MAX_LENGTH = 2000;

/**
 * Lets a teacher write or update feedback on a student's assignment completion.
 * PATCHes `/api/v1/assignments/[id]/completions/[studentId]` with `{ feedback }`.
 * An empty string clears existing feedback.
 */
export default function AssignmentFeedbackForm({
  assignmentId,
  studentId,
  initialFeedback,
  points,
  initialPointsAwarded,
  studentLabel,
}: AssignmentFeedbackFormProps) {
  const [feedback, setFeedback] = useState(initialFeedback ?? "");
  const [score, setScore] = useState(initialPointsAwarded?.toString() ?? "");
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useMutation("Failed to save feedback");

  const fieldLabel = studentLabel
    ? `Feedback for ${studentLabel}`
    : "Teacher feedback";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    await run(
      async () => {
        await api.call(endpoints.reviewCompletion, {
          params: { id: assignmentId, studentId },
          body: {
            feedback: feedback.trim(),
            pointsAwarded: score.trim() === "" ? null : Number(score),
          },
        });
        setSaved(true);
      },
      { refreshOnSuccess: true },
    );
  }

  return (
    <TeacherFormShell
      onSubmit={submit}
      busy={busy}
      canSubmit
      submitLabel={saved && !error ? "Saved" : "Save feedback"}
      busyLabel="Saving…"
    >
      <Field
        label="Score"
        hint={points == null ? "Optional score" : `Optional score / ${points}`}
      >
        <Input
          type="number"
          min={0}
          max={points ?? undefined}
          step={1}
          value={score}
          onChange={(e) => {
            setScore(e.target.value);
            setSaved(false);
          }}
          placeholder="Score"
          disabled={busy}
        />
      </Field>
      <Field label={fieldLabel} error={error ?? undefined}>
        <Textarea
          value={feedback}
          onChange={(e) => {
            setFeedback(e.target.value);
            setSaved(false);
          }}
          placeholder="Leave feedback for this student…"
          rows={2}
          maxLength={FEEDBACK_MAX_LENGTH}
          disabled={busy}
        />
      </Field>
    </TeacherFormShell>
  );
}
