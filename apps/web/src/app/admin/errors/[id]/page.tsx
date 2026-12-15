import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCapability } from "@/lib/auth/session";
import { CAPABILITIES } from "@/lib/access/rbac";
import { getErrorGroup, type ErrorOccurrenceRow } from "@/lib/observability/error-groups";
import { Badge, Card, Section } from "@/components/ui";
import { AdminPageHeader, AdminTableWrap, BarChart } from "@/components/admin";
import AdminErrorGroupActions from "@/components/admin/errors/AdminErrorGroupActions";
import { ERROR_STATUS_LABELS, errorSeverityVariant, errorStatusVariant } from "@/components/admin/errors/error-group-display";
import { formatDateTime } from "@/lib/format/display-format";

function extraSummary(extra: Record<string, unknown>): string {
  const entries = Object.entries(extra).filter(([, value]) => value !== undefined && value !== null && value !== "");
  if (entries.length === 0) return "—";
  return entries.map(([key, value]) => `${key}=${typeof value === "object" ? JSON.stringify(value) : String(value)}`).join(" · ");
}

function OccurrencesTable({ occurrences }: { occurrences: ErrorOccurrenceRow[] }) {
  if (occurrences.length === 0) return <p className="muted">No recent occurrences are kept for this group.</p>;
  return (
    <AdminTableWrap ariaLabel="Recent occurrences table (scrollable)">
      <thead>
        <tr>
          <th scope="col">When</th>
          <th scope="col">Request id</th>
          <th scope="col">Route</th>
          <th scope="col">Client</th>
          <th scope="col">Release</th>
          <th scope="col">Details</th>
        </tr>
      </thead>
      <tbody>
        {occurrences.map((occurrence) => (
          <tr key={occurrence.id}>
            <td className="text-[length:var(--text-sm)] text-text-muted">{formatDateTime(occurrence.occurredAt)}</td>
            <td>{occurrence.requestId ? <code>{occurrence.requestId}</code> : "—"}</td>
            <td className="text-[length:var(--text-sm)]">{occurrence.route ?? "—"}</td>
            <td className="text-[length:var(--text-sm)]">
              {occurrence.client ?? occurrence.source}
              {occurrence.appVersion ? ` ${occurrence.appVersion}` : ""}
            </td>
            <td>
              <code>{occurrence.release}</code>
            </td>
            <td className="max-w-md text-[length:var(--text-sm)] text-text-muted break-words">{extraSummary(occurrence.extra)}</td>
          </tr>
        ))}
      </tbody>
    </AdminTableWrap>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[length:var(--text-sm)] text-text-muted">{label}</dt>
      <dd className="m-0">{children}</dd>
    </div>
  );
}

export default async function AdminErrorGroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireCapability(CAPABILITIES.operationsView, `/admin/errors/${id}`);
  const group = await getErrorGroup(id);
  if (!group) notFound();

  return (
    <section className="stack">
      <Link href="/admin/errors" className="text-link hover:underline text-[length:var(--text-sm)]">
        ← All errors
      </Link>
      <AdminPageHeader subtitle={group.message} actions={<AdminErrorGroupActions groupId={group.id} status={group.status} />}>
        {group.name}
      </AdminPageHeader>

      <Card>
        <dl className="m-0 grid gap-[var(--space-3)] grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
          <Fact label="Status">
            <span className="inline-flex flex-wrap gap-[var(--space-1)]">
              <Badge variant={errorStatusVariant(group.status)}>{ERROR_STATUS_LABELS[group.status]}</Badge>
              {group.status === "OPEN" && group.regressedAt && <Badge variant="warning">Regressed {formatDateTime(group.regressedAt)}</Badge>}
            </span>
          </Fact>
          <Fact label="Source and severity">
            <span className="inline-flex flex-wrap gap-[var(--space-1)]">
              <Badge variant="neutral">{group.source}</Badge>
              <Badge variant={errorSeverityVariant(group.severity)}>{group.severity}</Badge>
            </span>
          </Fact>
          <Fact label="Events">{group.count}</Fact>
          <Fact label="First seen">
            {formatDateTime(group.firstSeenAt)} <code>{group.firstRelease}</code>
          </Fact>
          <Fact label="Last seen">
            {formatDateTime(group.lastSeenAt)} <code>{group.lastRelease}</code>
          </Fact>
          <Fact label="Last route">{group.lastRoute ?? "—"}</Fact>
          <Fact label="Top frame">{group.topFrame ? <code className="break-all">{group.topFrame}</code> : "—"}</Fact>
          <Fact label="Fingerprint">
            <code className="break-all">{group.fingerprint}</code>
          </Fact>
          {group.resolvedAt && <Fact label="Resolved">{formatDateTime(group.resolvedAt)}</Fact>}
        </dl>
      </Card>

      <Section title="Recent occurrences" density="compact">
        <OccurrencesTable occurrences={group.occurrences} />
      </Section>

      <Section title="Events per day (UTC)" density="compact">
        <BarChart title="Events per day (UTC)" buckets={group.daily.map((day) => ({ key: day.day, label: day.day.slice(5), count: day.count }))} />
      </Section>
    </section>
  );
}
