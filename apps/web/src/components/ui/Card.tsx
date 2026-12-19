import * as React from "react";
import { cn } from "@/lib/ui/cn";

/* Borderless: the surface separates from --bg through tone + --shadow-surface.
 * Callers may still opt into a stroke (e.g. `border border-danger`) for status. */
const CARD_BASE_CLASS =
  "bg-surface rounded-[var(--radius-lg)] shadow-[var(--shadow-surface)]";
const CARD_PADDING_CLASS =
  "p-[var(--surface-pad-compact)] sm:p-[var(--surface-pad)]";
const CARD_INTERACTIVE_CLASS = cn(
  "transition-[box-shadow,transform] cursor-pointer",
  "[transition-duration:var(--duration-base)] [transition-timing-function:var(--ease-standard)]",
  "hover:shadow-[var(--shadow-md)] hover:-translate-y-0.5",
);
const CARD_TITLE_CLASS = cn(
  "font-[family-name:var(--font-display)] font-semibold text-text",
  "text-[length:var(--type-card-title)] leading-[var(--leading-snug)]",
);

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Hover elevation + lift; use for link/clickable cards. */
  interactive?: boolean;
}

export function Card({ interactive, className, ...props }: CardProps) {
  return (
    <div
      className={cn(
        CARD_BASE_CLASS,
        CARD_PADDING_CLASS,
        interactive && CARD_INTERACTIVE_CLASS,
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex flex-col gap-[var(--space-1)]", className)}
      {...props}
    />
  );
}

export interface CardTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {
  /** Heading level to render. Defaults to "h3" — non-breaking for existing usage. */
  level?: "h2" | "h3" | "h4";
}

export function CardTitle({ level, className, ...props }: CardTitleProps) {
  const Tag = level ?? "h3";
  return (
    <Tag
      className={cn(
        CARD_TITLE_CLASS,
        className,
      )}
      {...props}
    />
  );
}

export function CardMeta({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      className={cn(
        "text-text-subtle text-[length:var(--type-ui)]",
        className,
      )}
      {...props}
    />
  );
}

export function CardBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("mt-[var(--space-3)] text-text", className)}
      {...props}
    />
  );
}

export function CardFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "mt-[var(--space-4)] flex items-center gap-[var(--space-3)]",
        className,
      )}
      {...props}
    />
  );
}
