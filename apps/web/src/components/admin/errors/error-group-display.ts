import type { BadgeProps } from "@/components/ui";

/** Badge tone for an error group's triage status. */
export function errorStatusVariant(status: string): BadgeProps["variant"] {
  if (status === "OPEN") return "danger";
  if (status === "RESOLVED") return "success";
  return "neutral";
}

/** Badge tone for a captured error's severity. */
export function errorSeverityVariant(severity: string): BadgeProps["variant"] {
  if (severity === "fatal" || severity === "error") return "danger";
  if (severity === "warning") return "warning";
  return "neutral";
}

export const ERROR_STATUS_LABELS: Record<string, string> = { OPEN: "Open", RESOLVED: "Resolved", IGNORED: "Ignored" };
