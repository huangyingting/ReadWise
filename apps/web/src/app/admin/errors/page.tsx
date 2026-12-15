import Link from "next/link";
import { ERROR_GROUP_STATUSES, ERROR_SOURCES, ERROR_WINDOWS, ErrorGroupsQuery } from "@readwise/contracts";
import { requireCapability } from "@/lib/auth/session";
import { CAPABILITIES } from "@/lib/access/rbac";
import { listErrorGroups, ERROR_GROUPS_PAGE_SIZE, type ErrorGroupSummary } from "@/lib/observability/error-groups";
import { Badge, Button, EmptyState, Input, Select } from "@/components/ui";
import { AdminFilterBar, AdminPageHeader, AdminPagination, AdminResultCount, AdminTableWrap } from "@/components/admin";
import { ERROR_STATUS_LABELS, errorSeverityVariant, errorStatusVariant } from "@/components/admin/errors/error-group-display";
import { formatDateTime } from "@/lib/format/display-format";

type SearchParams = Record<string, string | string[] | undefined>;

const WINDOW_LABELS: Record<(typeof ERROR_WINDOWS)[number], string> = { "24h": "Last 24 hours", "7d": "Last 7 days", "30d": "Last 30 days" };

function buildHref(filters: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === "" || value === false || (key === "page" && value === 1)) continue;
    sp.set(key, value === true ? "1" : String(value));
  }
  const qs = sp.toString();
  return qs ? `/admin/errors?${qs}` : "/admin/errors";
}

function ErrorGroupsTable({ groups, release }: { groups: ErrorGroupSummary[]; release: string }) {
  return (
    <AdminTableWrap ariaLabel="Error groups table (scrollable)">
      <thead>
        <tr>
          <th scope="col">Error</th>
          <th scope="col">Status</th>
          <th scope="col">Source</th>
          <th scope="col">Events</th>
          <th scope="col">Last seen</th>
          <th scope="col">First release</th>
        </tr>
      </thead>
      <tbody>
        {groups.map((group) => (
          <tr key={group.id}>
            <td className="max-w-md">
              <Link href={`/admin/errors/${group.id}`} className="text-link hover:underline">
                {group.name}: {group.message}
              </Link>
              <div className="text-[length:var(--text-sm)] text-text-muted truncate">
                {group.lastRoute ?? "—"} · <code>{group.fingerprint}</code>
              </div>
            </td>
            <td>
              <span className="inline-flex flex-wrap gap-[var(--space-1)]">
                <Badge variant={errorStatusVariant(group.status)}>{ERROR_STATUS_LABELS[group.status]}</Badge>
                {group.status === "OPEN" && group.regressedAt && <Badge variant="warning">Regressed</Badge>}
              </span>
            </td>
            <td>
              <span className="inline-flex flex-wrap gap-[var(--space-1)]">
                <Badge variant="neutral">{group.source}</Badge>
                <Badge variant={errorSeverityVariant(group.severity)}>{group.severity}</Badge>
              </span>
            </td>
            <td>
              {group.windowCount}
              <div className="text-[length:var(--text-sm)] text-text-muted">{group.count} total</div>
            </td>
            <td className="text-[length:var(--text-sm)] text-text-muted">{formatDateTime(group.lastSeenAt)}</td>
            <td className="text-[length:var(--text-sm)]">
              {group.firstRelease === release ? <Badge variant="primary">New</Badge> : <code>{group.firstRelease}</code>}
            </td>
          </tr>
        ))}
      </tbody>
    </AdminTableWrap>
  );
}

export default async function AdminErrorsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireCapability(CAPABILITIES.operationsView, "/admin/errors");
  const sp = await searchParams;
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  const filters = ErrorGroupsQuery.parse({
    status: first(sp.status),
    source: first(sp.source),
    window: first(sp.window),
    q: first(sp.q),
    newInRelease: first(sp.newInRelease),
    page: first(sp.page),
  });
  const result = await listErrorGroups(filters);
  const hasActiveFilters = Boolean(filters.status || filters.source || filters.q || filters.newInRelease);

  return (
    <section className="stack">
      <AdminPageHeader subtitle={`Errors captured by the web server, the worker, and the apps. Release ${result.release}.`}>
        Errors
      </AdminPageHeader>

      <AdminFilterBar>
        <Select name="window" defaultValue={filters.window} selectSize="sm" className="w-auto" aria-label="Time window">
          {ERROR_WINDOWS.map((window) => (
            <option key={window} value={window}>
              {WINDOW_LABELS[window]}
            </option>
          ))}
        </Select>
        <Select name="status" defaultValue={filters.status ?? ""} selectSize="sm" className="w-auto" aria-label="Filter by status">
          <option value="">All statuses</option>
          {ERROR_GROUP_STATUSES.map((status) => (
            <option key={status} value={status}>
              {ERROR_STATUS_LABELS[status]}
            </option>
          ))}
        </Select>
        <Select name="source" defaultValue={filters.source ?? ""} selectSize="sm" className="w-auto" aria-label="Filter by source">
          <option value="">All sources</option>
          {ERROR_SOURCES.map((source) => (
            <option key={source} value={source}>
              {source}
            </option>
          ))}
        </Select>
        <Input
          type="search"
          name="q"
          defaultValue={filters.q ?? ""}
          placeholder="Reference, request id, or message…"
          inputSize="sm"
          className="flex-[1_1_220px]"
          aria-label="Search errors by reference, request id, fingerprint, or message"
        />
        <label className="inline-flex items-center gap-[var(--space-1)] text-[length:var(--text-sm)]">
          <input type="checkbox" name="newInRelease" value="1" defaultChecked={filters.newInRelease} />
          New in this release
        </label>
        <Button type="submit" variant="primary" size="sm" className="w-auto">
          Filter
        </Button>
      </AdminFilterBar>

      <AdminResultCount total={result.total} page={result.page} pageSize={ERROR_GROUPS_PAGE_SIZE} noun="error groups" />

      {result.groups.length > 0 ? (
        <ErrorGroupsTable groups={result.groups} release={result.release} />
      ) : (
        <EmptyState
          title={hasActiveFilters ? "No errors match these filters" : "No errors in this window"}
          description={hasActiveFilters ? "Clear the filters to see every error group." : "Captured errors appear here within a few seconds."}
          action={hasActiveFilters ? { label: "Clear filters", href: buildHref({ window: filters.window }) } : undefined}
        />
      )}

      <AdminPagination
        page={result.page}
        totalPages={result.pageCount}
        buildHref={(page) => buildHref({ ...filters, page })}
      />
    </section>
  );
}
