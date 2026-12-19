import { Fragment } from "react";
import ThemeToggle from "@/components/shell/ThemeToggle";
import { WordmarkLink } from "@/components/shell/Wordmark";

const LEGAL_LINKS = [
  { label: "Privacy", href: "#" },
  { label: "Terms", href: "#" },
];

/**
 * Lightweight marketing footer — distinct from the M2 app shell footer. Brand
 * wordmark + minimal placeholder links + theme toggle. No sitemap columns.
 */
export function MarketingFooter() {
  return (
    <footer className="border-t border-border bg-bg-subtle">
      <div className="mx-auto flex max-w-[var(--marketing-container-w)] flex-col items-center gap-[var(--space-4)] px-[clamp(var(--space-6),5vw,var(--space-8))] py-[var(--space-7)] text-center text-[length:var(--text-sm)] text-text-subtle md:flex-row md:justify-between md:text-left">
        <WordmarkLink href="/" ariaLabel="ReadWise home" size="marketing" />

        <nav className="flex items-center gap-[var(--space-4)]" aria-label="Legal">
          {LEGAL_LINKS.map(({ label, href }, index) => (
            <Fragment key={label}>
              {index > 0 && <span aria-hidden="true">·</span>}
              <a href={href} className="text-text-subtle hover:text-primary-text">
                {label}
              </a>
            </Fragment>
          ))}
        </nav>

        <div className="flex items-center gap-[var(--space-4)]">
          <span>© 2026 ReadWise. Built for learners, by learners.</span>
          <ThemeToggle />
        </div>
      </div>
    </footer>
  );
}
