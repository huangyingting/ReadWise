/**
 * Builds the audit factory classroom commands expect: they decide the action,
 * target id, and metadata; the route supplies request context and target type.
 */
import type { Session } from "next-auth";
import type { AuditAction } from "@/lib/security/audit";

export function auditFor(context: { req: Request; session: Session; requestId: string }, targetType: string) {
  return ({ action, targetId, metadata }: { action: AuditAction; targetId: string; metadata: Record<string, unknown> }) => ({
    ...context,
    action,
    targetType,
    targetId,
    metadata,
  });
}
