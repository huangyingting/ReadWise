import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { articleHtmlToReaderText } from "@/lib/content-pipeline";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";
import {
  resolveCanonicalConflict,
  type ConflictResolveOutcome,
} from "@/lib/scraper/incremental/canonical-conflict-commit";

const ILLEGAL_MESSAGE: Record<string, string> = {
  "survivor-not-a-participant": "The selected article is not one of this conflict's contested identities",
  "no-participants": "This conflict has no contested public article to resolve onto",
  "wrong-conflict-type": "This conflict's type does not match the submitted decision; refresh and retry",
  "incumbent-candidate-missing": "This conflict's incumbent candidate no longer exists",
  "challenger-candidate-missing": "This conflict's challenger candidate no longer exists",
};

function throwResolveFailure(outcome: Extract<ConflictResolveOutcome, { ok: false }>): never {
  if (outcome.reason === "not-found") throw new ApiError(404, "Canonical conflict not found");
  if (outcome.reason === "stale") {
    throw new ApiError(409, "Conflict changed concurrently; refresh and retry", {
      code: "stale",
      details: { status: outcome.status },
    });
  }
  // A bad selection is a 400; every other illegal resolution is a 409.
  throw new ApiError(
    outcome.illegal === "survivor-not-a-participant" ? 400 : 409,
    ILLEGAL_MESSAGE[outcome.illegal] ?? "Resolution not allowed",
    { code: "illegal", details: { detail: outcome.illegal, status: outcome.status } },
  );
}

/**
 * Resolves one canonical conflict. Needs a reason, `confirm: true`, and exactly
 * one selector: `survivingArticleId` (type A) or `canonical` (type B); a
 * selector that does not match the conflict's kind is a 409. Resolution is
 * atomic and concurrency-safe (a concurrent resolver gets a `noop`).
 */
export const POST = defineV1Route(endpoints.adminResolveConflict, async ({ req, params, body, session, requestId }) => {
  if (!body.confirm) throw new ApiError(400, "Confirmation is required to resolve a canonical conflict");
  const hasSurvivor = body.survivingArticleId !== undefined;
  if (hasSurvivor === (body.canonical !== undefined)) {
    throw new ApiError(400, "Provide exactly one of survivingArticleId (Type A) or canonical (Type B) to resolve");
  }

  const outcome = await resolveCanonicalConflict(
    {
      conflictId: params.id,
      resolvedBy: session.user.id,
      // Forward only the chosen selector's shape.
      ...(hasSurvivor
        ? { survivingArticleId: body.survivingArticleId, migrateReaderData: body.migrateReaderData ?? false }
        : { canonical: body.canonical }),
    },
    { deriveReaderText: articleHtmlToReaderText },
  );
  if (!outcome.ok) throwResolveFailure(outcome);

  const audit = {
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminCanonicalConflictResolve,
    targetType: "canonical_conflict",
    targetId: outcome.conflictId,
  } as const;
  if (outcome.kind === "applied") {
    await recordAuditFromRequest({
      ...audit,
      metadata: {
        survivingArticleId: outcome.survivingArticleId,
        survivorCandidateId: outcome.survivorCandidateId,
        loserArticleCount: outcome.loserArticleIds.length,
        reason: body.reason,
        migrateReaderData: body.migrateReaderData ?? false,
        ...(outcome.migration ? { migration: outcome.migration } : {}),
      },
    });
    return {
      ok: true as const,
      outcome: "applied" as const,
      conflictId: outcome.conflictId,
      survivingArticleId: outcome.survivingArticleId,
      loserArticleIds: outcome.loserArticleIds,
      survivorCandidateId: outcome.survivorCandidateId,
      ...(outcome.migration ? { migration: outcome.migration } : {}),
    };
  }
  if (outcome.kind === "applied-type-b") {
    await recordAuditFromRequest({
      ...audit,
      metadata: {
        conflictType: "type-b",
        canonical: outcome.canonical,
        winnerCandidateId: outcome.winnerCandidateId,
        loserCandidateId: outcome.loserCandidateId,
        incumbentArticleArchived: outcome.archivedArticleId !== null,
        reason: body.reason,
      },
    });
    return {
      ok: true as const,
      outcome: "applied-type-b" as const,
      conflictId: outcome.conflictId,
      canonical: outcome.canonical,
      winnerCandidateId: outcome.winnerCandidateId,
      loserCandidateId: outcome.loserCandidateId,
      archivedArticleId: outcome.archivedArticleId,
    };
  }
  return {
    ok: true as const,
    outcome: "noop" as const,
    conflictId: outcome.conflictId,
    reason: outcome.reason,
    status: outcome.status,
  };
});
