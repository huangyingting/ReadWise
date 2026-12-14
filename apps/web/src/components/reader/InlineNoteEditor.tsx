"use client";

import { buildUrl, endpoints } from "@readwise/contracts";
import { useState, useRef, useCallback, type KeyboardEvent } from "react";
import { Pencil, Check, X } from "lucide-react";
import { requestJson } from "@/lib/api/client-fetch";
import { Button, IconButton, Textarea, Tooltip } from "@/components/ui";
import {
  captureOfflineMutationGeneration,
  isOfflineMutationGenerationCurrent,
  submitMutation,
  type OfflineMutationGeneration,
} from "@/lib/offline/sync-runtime";
import { OFFLINE_ACTOR_HEADER } from "@/lib/offline/offline-sync";

interface Props {
  highlightId: string;
  initialNote: string | null;
  maxLength?: number;
}

const NOTE_SAVE_HINT = "⌘↵ to save · Esc to cancel";

function normalizeNote(draft: string): { trimmed: string; payload: string | null } {
  const trimmed = draft.trim();
  return { trimmed, payload: trimmed || null };
}

function highlightEndpoint(highlightId: string): string {
  return buildUrl(endpoints.updateHighlight, { params: { id: highlightId } });
}

async function queueNoteEdit(
  highlightId: string,
  note: string | null,
  generation: OfflineMutationGeneration,
): Promise<boolean> {
  const result = await submitMutation({
    type: "highlight.note",
    endpoint: highlightEndpoint(highlightId),
    method: "PATCH",
    body: { note },
    dedupeKey: `hl-note:${highlightId}`,
    generation,
  });
  return result.sent || result.queued;
}

export default function InlineNoteEditor({
  highlightId,
  initialNote,
  maxLength = 2000,
}: Props) {
  const [note, setNote] = useState(initialNote ?? "");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const startEdit = useCallback(() => {
    setDraft(note);
    setSaveError(null);
    setEditing(true);
    setTimeout(() => textareaRef.current?.focus(), 0);
  }, [note]);

  const cancel = useCallback(() => {
    setEditing(false);
    setDraft(note);
    setSaveError(null);
  }, [note]);

  const save = useCallback(async () => {
    const generation = captureOfflineMutationGeneration();
    const { trimmed, payload } = normalizeNote(draft);
    const endpoint = highlightEndpoint(highlightId);

    setSaving(true);
    setSaveError(null);
    try {
      if (
        !generation.actorId ||
        !isOfflineMutationGenerationCurrent(generation)
      ) {
        throw new Error("Offline account ownership is unavailable");
      }
      await requestJson(endpoint, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          [OFFLINE_ACTOR_HEADER]: generation.actorId,
        },
        body: JSON.stringify({ note: payload }),
      });
      setNote(trimmed);
      setEditing(false);
    } catch {
      const queued = await queueNoteEdit(
        highlightId,
        payload,
        generation,
      );
      if (!queued) {
        setSaveError(
          "Could not save this note offline. Keep this page open and try again.",
        );
        return;
      }
      setNote(trimmed);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }, [draft, highlightId]);

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
    },
    [cancel, save],
  );

  if (editing) {
    return (
      <div className="mt-[var(--space-2)]">
        <Textarea
          ref={textareaRef}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setSaveError(null);
          }}
          onKeyDown={onKeyDown}
          maxLength={maxLength}
          rows={3}
          placeholder="Add a note…"
          className="w-full resize-y text-[length:var(--text-sm)]"
        />
        <div className="flex items-center gap-[var(--space-2)] mt-[var(--space-1)]">
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={save}
            disabled={saving}
            leadingIcon={<Check size={12} aria-hidden />}
          >
            Save
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={cancel}
            leadingIcon={<X size={12} aria-hidden />}
          >
            Cancel
          </Button>
          <span className="ml-auto text-[length:var(--text-xs)] text-text-subtle">
            {NOTE_SAVE_HINT}
          </span>
        </div>
        {saveError ? (
          <p
            role="alert"
            className="mt-[var(--space-1)] text-[length:var(--text-xs)] text-danger"
          >
            {saveError}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mt-[var(--space-2)] flex items-start gap-[var(--space-2)] group/note">
      {note ? (
        <p className="flex-1 text-[length:var(--text-sm)] text-text-muted whitespace-pre-wrap">
          {note}
        </p>
      ) : (
        <span className="flex-1 text-[length:var(--text-sm)] text-text-subtle italic">
          Add a note…
        </span>
      )}
      <Tooltip content="Edit note">
        <IconButton
          size="sm"
          onClick={startEdit}
          aria-label="Edit note"
          className="shrink-0 opacity-0 group-hover/note:opacity-100 focus:opacity-100 text-text-subtle hover:text-text transition-opacity"
        >
          <Pencil size={13} aria-hidden />
        </IconButton>
      </Tooltip>
    </div>
  );
}
