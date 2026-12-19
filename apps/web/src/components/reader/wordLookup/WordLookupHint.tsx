"use client";

import { useState, useEffect } from "react";
import { X } from "lucide-react";
import { IconButton } from "@/components/ui";
import { cn } from "@/lib/ui/cn";
import { STORAGE_KEYS } from "@/lib/ui/storage-keys";

const HINT_DISMISSED_KEY = STORAGE_KEYS.HINT_DISMISSED;

function hasDismissedHint(): boolean {
  try {
    return Boolean(localStorage.getItem(HINT_DISMISSED_KEY));
  } catch {
    return false;
  }
}

function persistDismissedHint(): void {
  try {
    localStorage.setItem(HINT_DISMISSED_KEY, "1");
  } catch {
    // ignore
  }
}

/**
 * One-shot dismissible word-lookup / reading hint.
 * Hidden once the user dismisses it — persists across sessions via localStorage.
 */
export default function WordLookupHint() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!hasDismissedHint()) {
      setVisible(true);
    }
  }, []);

  function dismiss() {
    setVisible(false);
    persistDismissedHint();
  }

  if (!visible) return null;

  return (
    <p className={cn("muted word-lookup-hint flex items-start gap-2")}>
      {/* Touch screens have no hover or keyboard shortcut; word the hint for taps. */}
      <span className="flex-1 pointer-coarse:hidden">
        Click a word to define it · Select text to highlight or add a note · Use{" "}
        <kbd className="font-[family-name:inherit] text-[length:0.9em]">⌘/Ctrl+E</kbd> with a selection
      </span>
      <span className="hidden flex-1 pointer-coarse:inline">
        Tap a word to define it · Press and hold to select text, then highlight it or add a note
      </span>
      <IconButton
        size="sm"
        onClick={dismiss}
        aria-label="Dismiss hint"
        className="shrink-0 text-text-subtle hover:text-text transition-colors mt-px"
      >
        <X size={14} aria-hidden />
      </IconButton>
    </p>
  );
}
