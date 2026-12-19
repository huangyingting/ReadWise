import { prisma } from "@/lib/database/prisma";
import { createLogger, getRequestContext } from "@/lib/observability/logger";
import { isSensitiveMetadataKey, redactSensitiveValue } from "@/lib/security/redaction";
import { clientIp } from "@/lib/security/client-ip";
import { truncateStr } from "@/lib/utils/pure";
import type { Prisma } from "@prisma/client";
import { auditLogRetentionDays } from "@/lib/runtime-config/security";

export const AUDIT_ACTIONS = {
  adminArticleDelete: "admin.article.delete",
  adminArticleRebuild: "admin.article.rebuild_ai",
  adminArticleIngest: "admin.article.ingest",
  adminArticleLevelSave: "admin.article.level_save",
  adminArticleLevelDelete: "admin.article.level_delete",
  adminArticleLevelGenerate: "admin.article.level_generate",
  adminMemberRoleUpdate: "admin.member.role_update",
  adminMemberDelete: "admin.member.delete",
  adminMemberRevokeSessions: "admin.member.revoke_sessions",
  adminMemberExport: "admin.member.export",
  adminMemberRepair: "admin.member.repair",
  adminMemberResendHelp: "admin.member.resend_help",
  adminAccountInvitationCreate: "admin.account_invitation.create",
  adminAccountInvitationRotate: "admin.account_invitation.rotate",
  adminAccountInvitationRevoke: "admin.account_invitation.revoke",
  accountInvitationAccept: "account.invitation.accept",
  adminTagRename: "admin.tag.rename",
  adminTagDelete: "admin.tag.delete",
  adminTagMerge: "admin.tag.merge",
  adminOrganizationCreate: "admin.organization.create",
  adminSeriesCreate: "admin.series.create",
  adminSeriesUpdate: "admin.series.update",
  adminSeriesDelete: "admin.series.delete",
  adminSeriesReorder: "admin.series.reorder",
  classroomRename: "classroom.rename",
  classroomArchive: "classroom.archive",
  classroomUnarchive: "classroom.unarchive",
  classroomDelete: "classroom.delete",
  orgMemberAdd: "org.member.add",
  orgMemberRoleUpdate: "org.member.role_update",
  orgMemberRemove: "org.member.remove",
  classroomMemberAdd: "classroom.member.add",
  classroomMemberRemove: "classroom.member.remove",
  classroomJoinCodeRotated: "classroom.join_code.rotated",
  classroomJoinCodeDisabled: "classroom.join_code.disabled",
  classroomJoinedViaCode: "classroom.joined_via_code",
  classroomJoinCodeFailed: "classroom.join_code.failed",
  textSetCreated: "text_set.create",
  textSetUpdated: "text_set.update",
  textSetDeleted: "text_set.delete",
  textSetDuplicated: "text_set.duplicate",
  textSetAssigned: "text_set.assign",
  writeSubmissionGraded: "write_submission.grade",
  writeSubmissionReturned: "write_submission.return",
  assignmentAnnotationCreated: "assignment_annotation.create",
  assignmentAnnotationUpdated: "assignment_annotation.update",
  assignmentAnnotationDeleted: "assignment_annotation.delete",
  assignmentPollSaved: "assignment_poll.save",
  assignmentPollDeleted: "assignment_poll.delete",
  assignmentCheckCreated: "assignment_check.create",
  assignmentCheckDeleted: "assignment_check.delete",
  assignmentUpdate: "assignment.update",
  assignmentDelete: "assignment.delete",
  assignmentReview: "assignment.review",
  assignmentCreate: "assignment.create",
  assignmentRemind: "assignment.remind",
  assignmentReopen: "assignment.reopen",
  adminScrapeTrigger: "admin.scrape.trigger",
  adminSourceToggle: "admin.source.toggle",
  adminSourceSync: "admin.source.sync",
  adminDiscoverySourceLifecycle: "admin.discovery_source.lifecycle",
  adminCandidateReview: "admin.candidate.review",
  adminCandidateReactivate: "admin.candidate.reactivate",
  adminCanonicalConflictResolve: "admin.canonical_conflict.resolve",
  adminArticleRecover: "admin.article.recover",
  adminSourceTrustPromotion: "admin.source.trust_promotion",
  adminBackfillCreate: "admin.backfill.create",
  adminBackfillControl: "admin.backfill.control",
  adminForceRescrapeActivate: "admin.force_rescrape.activate",
  adminForceRescrapeFail: "admin.force_rescrape.fail",
  adminArticleReview: "admin.article.review",
  adminArticleTakedown: "admin.article.takedown",
  adminJobRetry: "admin.job.retry",
  adminJobCancel: "admin.job.cancel",
  adminJobArchive: "admin.job.archive",
  adminJobBackfill: "admin.job.backfill",
  articleImport: "article.import",
  accountExport: "account.export",
  accountDelete: "account.delete",
  securityAdminAccessDenied: "security.admin_access_denied",
  adminAuditLogRead: "admin.audit_logs.read",
  userContentReport: "user.content_report",
  adminReportResolve: "admin.report.resolve",
  adminReportDismiss: "admin.report.dismiss",
  adminReportReview: "admin.report.review",
  adminLedgerErasure: "admin.ledger_erasure",
  adminErrorGroupStatus: "admin.error_group.status",
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];
export type AuditMetadataValue =
  | string
  | number
  | boolean
  | null
  | AuditMetadataValue[]
  | { [key: string]: AuditMetadataValue };
export type AuditMetadata = Record<string, AuditMetadataValue>;

type AuditSession = {
  user?: {
    id?: string | null;
    role?: string | null;
  } | null;
} | null;

export type AuditLogInput = {
  action: AuditAction | string;
  actorId?: string | null;
  actorRole?: string | null;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown> | null;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
};

export type AuditRequestInput = Omit<
  AuditLogInput,
  "actorId" | "actorRole" | "ipAddress" | "userAgent"
> & {
  req: Request;
  session?: AuditSession;
};

export type AuditLogRow = {
  id: string;
  action: string;
  actorId: string | null;
  actorRole: string | null;
  targetType: string;
  targetId: string | null;
  metadata: AuditMetadata;
  requestId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
};

export type AuditClient = Pick<Prisma.TransactionClient, "auditLog">;

export type ListAuditLogsOptions = {
  page?: number;
  pageSize?: number;
  action?: string | null;
  actorId?: string | null;
  targetType?: string | null;
};

const logger = createLogger("audit");
const MAX_METADATA_KEYS = 25;
const MAX_METADATA_DEPTH = 3;
const MAX_METADATA_KEY_LENGTH = 80;
const MAX_ARRAY_ITEMS = 20;
const MAX_STRING_LENGTH = 200;
const MAX_USER_AGENT_LENGTH = 512;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const REDACTED = "[redacted]";

function auditLogWhereFromOptions(opts: ListAuditLogsOptions) {
  return {
    ...(opts.action ? { action: opts.action } : {}),
    ...(opts.actorId ? { actorId: opts.actorId } : {}),
    ...(opts.targetType ? { targetType: opts.targetType } : {}),
  };
}

function retentionDaysFromInput(olderThanDays: number): number {
  return Number.isFinite(olderThanDays) && olderThanDays > 0
    ? Math.floor(olderThanDays)
    : auditLogRetentionDays();
}

function oldAuditLogsWhere(olderThanDays: number, now: Date) {
  const days = retentionDaysFromInput(olderThanDays);
  return { createdAt: { lt: new Date(now.getTime() - days * MS_PER_DAY) } };
}

function normalizeOptionalString(value: string | null | undefined, max = MAX_STRING_LENGTH): string | null {
  if (!value) return null;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return cleaned ? truncateStr(cleaned, max, "…") : null;
}

function redactSensitiveString(value: string): string {
  return truncateStr(redactSensitiveValue(value), MAX_STRING_LENGTH, "…");
}

function sanitizeMetadataEntry(
  key: string,
  value: unknown,
  depth: number,
): [string, AuditMetadataValue] {
  return [
    truncateStr(key, MAX_METADATA_KEY_LENGTH, "…"),
    isSensitiveMetadataKey(key) ? REDACTED : sanitizeValue(value, depth),
  ];
}

function sanitizeMetadataEntries(
  entries: Array<[string, unknown]>,
  valueDepth: number,
): AuditMetadata {
  const out: AuditMetadata = {};
  for (const [key, value] of entries.slice(0, MAX_METADATA_KEYS)) {
    const [safeKey, safeValue] = sanitizeMetadataEntry(key, value, valueDepth);
    out[safeKey] = safeValue;
  }
  return out;
}

function sanitizeValue(value: unknown, depth: number): AuditMetadataValue {
  if (depth > MAX_METADATA_DEPTH) return "[truncated]";
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") return redactSensitiveString(value);
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY_ITEMS).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === "object") {
    return sanitizeMetadataEntries(Object.entries(value), depth + 1);
  }
  return String(value);
}

export function sanitizeAuditMetadata(input: Record<string, unknown> | null | undefined): AuditMetadata {
  if (!input) return {};
  return sanitizeMetadataEntries(Object.entries(input), 0);
}

function firstHeader(req: Request, names: string[]): string | null {
  for (const name of names) {
    const value = req.headers.get(name);
    if (value) return value;
  }
  return null;
}

export function auditRequestInfo(req: Request): Pick<AuditLogInput, "ipAddress" | "userAgent"> {
  // Use the trusted-proxy aware resolver (RW-027) so audit records carry the
  // same normalized client identity as rate limiting. Falls back to a raw
  // header value only when the resolver cannot determine an IP.
  const resolved = clientIp(req);
  const fallback = firstHeader(req, ["x-forwarded-for", "x-real-ip", "cf-connecting-ip"])?.split(",")[0];
  const ipAddress = normalizeOptionalString(resolved ?? fallback, 128);
  const userAgent = normalizeOptionalString(req.headers.get("user-agent"), MAX_USER_AGENT_LENGTH);
  return { ipAddress, userAgent };
}

export function parseAuditMetadata(raw: string | null | undefined): AuditMetadata {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? sanitizeAuditMetadata(parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function recordAuditLog(
  input: AuditLogInput,
  client: AuditClient = prisma,
): Promise<void> {
  const requestContext = getRequestContext();
  const data = {
    action: truncateStr(input.action, 120, "…"),
    actorId: normalizeOptionalString(input.actorId, 200),
    actorRole: normalizeOptionalString(input.actorRole, 50),
    targetType: truncateStr(input.targetType, 80, "…"),
    targetId: normalizeOptionalString(input.targetId, 200),
    metadata: JSON.stringify(sanitizeAuditMetadata(input.metadata)),
    requestId: normalizeOptionalString(input.requestId ?? requestContext?.requestId, 100),
    ipAddress: normalizeOptionalString(input.ipAddress, 128),
    userAgent: normalizeOptionalString(input.userAgent, MAX_USER_AGENT_LENGTH),
  };

  try {
    await client.auditLog.create({ data });
  } catch (err) {
    logger.error("audit.write_failed", {
      action: data.action,
      targetType: data.targetType,
      targetId: data.targetId,
      machineReason: "audit_write_failed",
    });
    throw err;
  }
}

export async function tryRecordAuditLog(
  input: AuditLogInput,
  client: AuditClient = prisma,
): Promise<void> {
  try {
    await recordAuditLog(input, client);
  } catch {
    // recordAuditLog already emits the structured failure. This best-effort path
    // is used only for denied access attempts where preserving the auth response
    // is more important than surfacing an audit persistence error to the client.
  }
}

export function auditInputFromRequest(input: AuditRequestInput): AuditLogInput {
  const { req, session, ...rest } = input;
  return {
    ...rest,
    actorId: session?.user?.id ?? null,
    actorRole: session?.user?.role ?? null,
    ...auditRequestInfo(req),
  };
}

export async function recordAuditFromRequest(
  input: AuditRequestInput,
  client: AuditClient = prisma,
): Promise<void> {
  await recordAuditLog(auditInputFromRequest(input), client);
}

export async function tryRecordAuditFromRequest(
  input: AuditRequestInput,
  client: AuditClient = prisma,
): Promise<void> {
  await tryRecordAuditLog(auditInputFromRequest(input), client);
}

export async function listAuditLogs(
  opts: ListAuditLogsOptions = {},
  client: AuditClient = prisma,
) {
  const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 50));
  const page = Math.max(1, opts.page ?? 1);
  const where = auditLogWhereFromOptions(opts);

  const [total, rows] = await Promise.all([
    client.auditLog.count({ where }),
    client.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const logs: AuditLogRow[] = rows.map((row) => ({
    ...row,
    metadata: parseAuditMetadata(row.metadata),
  }));

  return {
    logs,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/**
 * Deletes audit log entries older than the retention window (#712-B).
 * `olderThanDays` defaults to {@link auditLogRetentionDays} (env:
 * `AUDIT_LOG_RETENTION_DAYS`, default 730 days / 2 years). Returns the number
 * of rows removed. Intended to be run from a scheduled job or CLI script.
 *
 * NOTE: Audit logs serve compliance and forensic purposes. The default 2-year
 * window covers common regulatory frameworks (PCI-DSS, SOC 2). Do NOT reduce
 * this window without a legal/compliance review.
 */
export async function pruneOldAuditLogs(
  olderThanDays: number = auditLogRetentionDays(),
  client: AuditClient = prisma,
  now: Date = new Date(),
): Promise<number> {
  const result = await client.auditLog.deleteMany({
    where: oldAuditLogsWhere(olderThanDays, now),
  });
  return result.count;
}

/** Counts audit log entries older than the retention window without deleting them. */
export async function countOldAuditLogs(
  olderThanDays: number = auditLogRetentionDays(),
  client: AuditClient = prisma,
  now: Date = new Date(),
): Promise<number> {
  return client.auditLog.count({
    where: oldAuditLogsWhere(olderThanDays, now),
  });
}
