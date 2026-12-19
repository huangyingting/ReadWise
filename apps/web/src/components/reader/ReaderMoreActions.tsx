"use client";

/**
 * Secondary reader actions (offline, cite, print, set as today's article).
 * Inline on wider screens; on phones they sit behind a "More" toggle so the
 * article text starts on the first screen. The actions render once, so each
 * keeps its own state whichever layout is showing.
 */

import { useId, useState, type ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/ui/cn";

export default function ReaderMoreActions({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="sm:hidden"
        aria-expanded={open}
        aria-controls={id}
        leadingIcon={<MoreHorizontal size={14} aria-hidden />}
        onClick={() => setOpen((value) => !value)}
      >
        More
      </Button>
      <div
        id={id}
        className={cn(open ? "flex basis-full flex-wrap items-center gap-[var(--space-3)]" : "hidden", "sm:contents")}
      >
        {children}
      </div>
    </>
  );
}
