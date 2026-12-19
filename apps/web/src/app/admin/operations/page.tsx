import Link from "next/link";
import { requireCapability } from "@/lib/auth/session";
import { CAPABILITIES } from "@/lib/access/rbac";
import { getOpsHealthSummary, type OpsCheck, type OpsCheckKey, type OpsCheckStatus } from "@/lib/observability/ops-health";
import { Badge, Card, type BadgeProps } from "@/components/ui";
import { AdminPageHeader } from "@/components/admin";
import { formatDateTime } from "@/lib/format/display-format";

export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<OpsCheckStatus, string> = { ok: "OK", warn: "Warning", fail: "Failing" };
const STATUS_VARIANTS: Record<OpsCheckStatus, BadgeProps["variant"]> = { ok: "success", warn: "warning", fail: "danger" };

/** Title and the admin page that explains each check. */
const CHECKS: Record<OpsCheckKey, { title: string; href?: string; linkLabel?: string }> = {
  database: { title: "Database" },
  worker: { title: "Background worker", href: "/admin/jobs", linkLabel: "Jobs" },
  jobs: { title: "Job queue", href: "/admin/jobs", linkLabel: "Jobs" },
  errors: { title: "Errors", href: "/admin/errors", linkLabel: "Errors" },
  email: { title: "Account email", href: "/admin/invitations", linkLabel: "Invitations" },
  ai: { title: "AI", href: "/admin/analytics/ai", linkLabel: "AI usage" },
};

function CheckCard({ check }: { check: OpsCheck }) {
  const meta = CHECKS[check.key];
  return (
    <Card>
      <div className="stack">
        <div className="flex items-center justify-between gap-[var(--space-2)]">
          <h2 className="m-0 font-semibold text-[length:var(--type-ui)]">{meta.title}</h2>
          <Badge variant={STATUS_VARIANTS[check.status]}>{STATUS_LABELS[check.status]}</Badge>
        </div>
        <p className="m-0 text-[length:var(--text-sm)] text-text-muted">{check.summary}</p>
        {meta.href && (
          <Link href={meta.href} className="text-link hover:underline text-[length:var(--text-sm)]">
            {meta.linkLabel}
          </Link>
        )}
      </div>
    </Card>
  );
}

export default async function AdminOperationsPage() {
  await requireCapability(CAPABILITIES.operationsView, "/admin/operations");
  const summary = await getOpsHealthSummary();

  return (
    <section className="stack">
      <AdminPageHeader
        subtitle={`Release ${summary.release} · checked ${formatDateTime(summary.checkedAt)}`}
        actions={<Badge variant={STATUS_VARIANTS[summary.status]}>{STATUS_LABELS[summary.status]}</Badge>}
      >
        Operations health
      </AdminPageHeader>
      <div className="grid gap-[var(--space-3)] grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
        {summary.checks.map((check) => (
          <CheckCard key={check.key} check={check} />
        ))}
      </div>
    </section>
  );
}
