/**
 * PURE, client-safe helpers for the admin organizations islands (#1163).
 *
 * Owns the presentation contract for the two client islands on the platform-admin
 * organizations surface WITHOUT any React/DOM/network:
 *   - the "Create organization" form (POST `/api/v1/admin/organizations`), and
 *   - the "Add member" form, which REUSES `POST /api/v1/orgs/[id]/members`,
 *   - the per-member role/remove actions, which REUSE the existing tenant routes
 *     `/api/v1/orgs/[id]/members/[memberId]` (PATCH/DELETE) rather than duplicating
 *     them (those routes already grant the system-admin super-user bypass).
 *
 * Keeping the request DTOs here (client-safe, imports nothing from the server)
 * lets the islands be verified without jsdom.
 */
import type { MembershipRole } from "@prisma/client";

/** Roles an admin may assign to an existing org member from this surface. */
export const ADMIN_ORG_MEMBER_ROLES = [
  "OrgAdmin",
  "Teacher",
  "Member",
  "Student",
] as const satisfies readonly MembershipRole[];

/** Request body for creating an organization from the admin surface. */
export interface CreateOrganizationRequest {
  name: string;
  slug?: string;
  ownerUserId: string;
}

/** Request body for adding/re-roling an organization member. */
export interface AddOrganizationMemberRequest {
  userId: string;
  role: MembershipRole;
}

/**
 * Builds the exact POST body for creating an organization. Trims inputs and
 * omits `slug` when blank (the server derives it from the name). PURE.
 */
export function createOrganizationBody(input: {
  name: string;
  slug?: string;
  ownerUserId: string;
}): CreateOrganizationRequest {
  const slug = (input.slug ?? "").trim();
  return {
    name: input.name.trim(),
    ownerUserId: input.ownerUserId.trim(),
    ...(slug.length > 0 ? { slug } : {}),
  };
}

/**
 * Builds the exact POST body for adding (or re-roling) an organization member.
 * Keeps this pure so the client island can be source-tested without DOM/network.
 */
export function addOrganizationMemberBody(input: {
  userId: string;
  role: MembershipRole;
}): AddOrganizationMemberRequest {
  return {
    userId: input.userId.trim(),
    role: input.role,
  };
}
