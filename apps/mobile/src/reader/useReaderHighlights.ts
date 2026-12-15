/**
 * Highlight state for the reader screen: paints the learner's highlights into
 * the WebView, turns the current selection into a highlight, and drives the
 * highlight sheet (colour, note, flashcard, delete).
 */
import { useEffect, useState } from "react";
import type { ArticleHighlight, ReadingLevelKey } from "@readwise/contracts";
import {
  useAddHighlightToFlashcards,
  useArticleHighlights,
  useCreateHighlight,
  useDeleteHighlight,
  useUpdateHighlight,
} from "@/api/collections";
import { errorMessage } from "@/ui/primitives";
import type { HighlightColor } from "@/ui/theme";
import { CLEAR_SELECTION_SCRIPT, highlightPaintScript } from "./highlights";
import type { HighlightAnchor } from "./reader-messages";

const NO_HIGHLIGHTS: ArticleHighlight[] = [];

export function useReaderHighlights(articleId: string, level: ReadingLevelKey, inject: (script: string) => void) {
  const list = useArticleHighlights(articleId, level);
  const create = useCreateHighlight(articleId, level);
  const update = useUpdateHighlight();
  const remove = useDeleteHighlight();
  const addCard = useAddHighlightToFlashcards();
  // Counts document loads: switching levels reloads the web view, which then needs repainting.
  const [loads, setLoads] = useState(0);
  const [selection, setSelection] = useState<HighlightAnchor | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [cards, setCards] = useState<Record<string, "created" | "existing">>({});
  const highlights = list.data?.highlights ?? NO_HIGHLIGHTS;

  useEffect(() => {
    if (loads > 0) inject(highlightPaintScript(highlights));
  }, [loads, highlights, inject]);

  // A just-created highlight is shown from the create response until the list refetches.
  const created = create.data?.highlight;
  const open = highlights.find((highlight) => highlight.id === openId) ?? (created?.id === openId ? created : null) ?? null;
  const sheetError = update.error ?? remove.error ?? addCard.error;

  function resetSheetErrors() {
    update.reset();
    remove.reset();
    addCard.reset();
  }

  return {
    /** Call whenever the web view finishes loading a document, so its highlights are painted. */
    onLoaded: () => setLoads((count) => count + 1),
    selection,
    onSelection: (anchor: HighlightAnchor | null) => {
      setSelection(anchor);
      if (anchor) create.reset();
    },
    creating: create.isPending,
    createError: create.isError ? errorMessage(create.error, "Could not save the highlight.") : null,
    highlightSelection: () => {
      if (!selection) return;
      create.mutate(
        { ...selection, color: "yellow" },
        {
          onSuccess: ({ highlight }) => {
            inject(CLEAR_SELECTION_SCRIPT);
            setSelection(null);
            resetSheetErrors();
            setOpenId(highlight.id);
          },
        },
      );
    },
    open,
    openHighlight: (id: string) => {
      resetSheetErrors();
      setOpenId(id);
    },
    close: () => setOpenId(null),
    busy: update.isPending || remove.isPending || addCard.isPending,
    sheetError: sheetError ? errorMessage(sheetError, "Something went wrong. Try again.") : null,
    card: open ? (cards[open.id] ?? null) : null,
    setColor: (color: HighlightColor) => open && update.mutate({ id: open.id, color }),
    saveNote: (note: string | null) => open && update.mutate({ id: open.id, note, baseUpdatedAt: open.updatedAt }),
    addCard: () =>
      open &&
      addCard.mutate(open.id, {
        onSuccess: ({ created: isNew }) => setCards((prev) => ({ ...prev, [open.id]: isNew ? "created" : "existing" })),
      }),
    deleteOpen: () => open && remove.mutate(open.id, { onSuccess: () => setOpenId(null) }),
  };
}
