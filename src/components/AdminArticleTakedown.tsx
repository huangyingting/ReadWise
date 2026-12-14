"use client";

import { endpoints, isOneOf, TAKEDOWN_STATES } from "@readwise/contracts";
import { api } from "@/lib/api-v1/web-client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@/hooks/useMutation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Field } from "@/components/ui/Field";

export type TakedownStateOption = { value: string; label: string };

export type AdminArticleTakedownProps = {
  articleId: string;
  currentState: string;
  stateOptions: TakedownStateOption[];
  currentRightsNote: string;
};

function optionalTrimmed(value: string) {
  return value.trim() || undefined;
}

function willForceDraft(nextState: string, currentState: string) {
  return nextState !== "active" && nextState !== currentState;
}

/**
 * Rights / takedown control (RW-047) on the admin article detail page. Applying
 * any non-active state forces the article to DRAFT so it leaves public feeds and
 * records a review-history row.
 */
export default function AdminArticleTakedown({
  articleId,
  currentState,
  stateOptions,
  currentRightsNote,
}: AdminArticleTakedownProps) {
  const router = useRouter();
  const [state, setState] = useState(currentState);
  const [note, setNote] = useState("");
  const [rightsNote, setRightsNote] = useState(currentRightsNote);
  const { busy, error, run } = useMutation("Takedown failed");
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const willUnpublish = willForceDraft(state, currentState);

  async function apply() {
    const nextState = state;
    if (!isOneOf(TAKEDOWN_STATES, nextState)) return;
    await run(async () => {
      await api.call(endpoints.adminTakedownArticle, {
        params: { id: articleId },
        body: { state: nextState, note: optionalTrimmed(note), rightsNote: optionalTrimmed(rightsNote) },
      });
      setNote("");
      setSavedAt(Date.now());
      router.refresh();
    });
  }

  return (
    <div className="stack">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-[var(--space-4)]">
        <Field label="Rights state">
          <Select value={state} onChange={(e) => setState(e.target.value)} selectSize="sm">
            {stateOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Rights note" hint="Licensing / usage note kept with the article.">
          <Input
            value={rightsNote}
            onChange={(e) => setRightsNote(e.target.value)}
            inputSize="sm"
            placeholder="e.g. removed at publisher request"
          />
        </Field>
      </div>

      <Field label="Action note (optional)">
        <Input value={note} onChange={(e) => setNote(e.target.value)} inputSize="sm" />
      </Field>

      {willUnpublish && (
        <p className="m-0 text-warning-text text-[length:var(--text-sm)]">
          This will unpublish the article and remove it from public feeds.
        </p>
      )}

      <div className="flex items-center gap-[var(--space-3)]">
        <Button
          variant={willUnpublish ? "danger" : "primary"}
          size="sm"
          onClick={apply}
          disabled={busy}
          className="w-auto"
        >
          {busy ? "Applying…" : "Apply"}
        </Button>
        {savedAt && !error && (
          <span className="text-success-text text-[length:var(--text-sm)]">Applied.</span>
        )}
      </div>

      {error && (
        <p className="m-0 text-danger-text text-[length:var(--text-sm)]">
          {error}
        </p>
      )}
    </div>
  );
}
