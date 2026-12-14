"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui";
import { cn, focusRing } from "@/lib/ui/cn";
import { PRIMARY_TABS, READER_ROUTE_PREFIX, isActivePath } from "./nav-items";
import MoreSheet from "./MoreSheet";
import type { ShellUser } from "./types";

/** Dashboard reads as "Home" in the compact bottom bar (href stays /dashboard). */
const TAB_LABELS: Record<string, string> = {
  "/dashboard": "Home",
};

function getTabLabel(href: string, fallback: string): string {
  return TAB_LABELS[href] ?? fallback;
}

function itemClass(active: boolean): string {
  return cn(
    "flex flex-1 flex-col items-center justify-center gap-[2px]",
    // min-h keeps items at the full content-height token; the nav adds
    // padding-bottom below items for the home indicator (see nav className).
    "min-h-[var(--bottom-bar-h)] px-[var(--space-1)] py-[var(--space-1)]",
    "text-[length:var(--text-xs)] font-medium",
    "transition-colors [transition-duration:var(--duration-fast)]",
    active ? "text-[var(--teal-text)]" : "text-text-muted hover:text-text",
    focusRing,
  );
}

/**
 * Mobile primary navigation — a fixed bottom tab bar visible only below `md`.
 * Renders the four `PRIMARY_TABS` (Home/Browse/Study/Progress) plus a "More"
 * button that opens the `MoreSheet` (secondary + utility actions). The desktop
 * sidebar owns nav at `md+`, so this self-hides there. Sits below modal sheets
 * (z-[var(--z-overlay)] < Sheet's z-[var(--z-popover)]). Safe-area aware via
 * `env(safe-area-inset-bottom)`. */
export default function BottomTabBar({ user }: { user: ShellUser }) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);

  // Close the More sheet on navigation.
  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  // #153: hide the bottom tab bar inside the reader (focused reading) so it
  // never collides with the fixed ReaderMiniPlayer / reading toolbar. The reader
  // owns its own bottom chrome (mini-player + Tools sheet) on mobile.
  if (pathname?.startsWith(READER_ROUTE_PREFIX)) {
    return null;
  }

  return (
    <>
      <nav
        aria-label="Primary"
        className={cn(
          "md:hidden fixed inset-x-0 bottom-0 z-[var(--z-overlay)]",
          "flex items-stretch",
          // No fixed height: total height = item content (--bottom-bar-h via
          // min-h on each item) + home-indicator safe area below.
          "bg-surface border-t border-border",
          "[padding-bottom:env(safe-area-inset-bottom,0px)]",
        )}
      >
        {PRIMARY_TABS.map(({ href, label, icon: Icon }) => {
          const active = isActivePath(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={itemClass(active)}
            >
              <Icon size={22} aria-hidden />
             <span>{getTabLabel(href, label)}</span>
            </Link>
          );
        })}
        <Button
          variant="ghost"
          size="sm"
          aria-haspopup="dialog"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen(true)}
          className={itemClass(moreOpen)}
          leadingIcon={<MoreHorizontal size={22} aria-hidden />}
        >
          <span>More</span>
        </Button>
      </nav>

      <MoreSheet
        user={user}
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
      />
    </>
  );
}
