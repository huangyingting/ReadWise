/**
 * API route auth guards.
 *
 * @server-only — Must never be imported from a "use client" file.
 * For API route handlers only. See ADR-0010.
 */
import type { Capability } from "@/lib/access/rbac";
import {
  loadSession,
  sessionHasCapability,
  type AuthResult,
} from "@/lib/auth/session-core";
import { bearerToken, resolveDeviceToken } from "@/lib/auth/device-sessions";
import { NextResponse } from "next/server";

export type { AuthResult };

const UNAUTHORIZED_ERROR = "Unauthorized";
const FORBIDDEN_ERROR = "Forbidden";

function apiError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

/**
 * Requires a signed-in caller. A request carrying `Authorization: Bearer` is
 * authenticated by its device token only (native clients, ADR-0011); otherwise
 * the NextAuth session cookie is used.
 */
export async function requireSessionApi(req?: Request): Promise<AuthResult> {
  const token = req ? bearerToken(req) : null;
  const session = token ? await resolveDeviceToken(token) : await loadSession();
  if (!session) {
    return { error: apiError(UNAUTHORIZED_ERROR, 401) };
  }
  return { session };
}

/**
 * Route-handler guard requiring a named capability (RW-011). Returns 401 for an
 * unauthenticated request, 403 when the session lacks the capability, otherwise
 * the session. Use this to protect API routes by capability instead of role.
 */
export async function requireCapabilityApi(
  capability: Capability,
  req?: Request,
): Promise<AuthResult> {
  const result = await requireSessionApi(req);
  if (result.error) {
    return result;
  }
  if (!sessionHasCapability(result.session, capability)) {
    return {
      session: result.session,
      error: apiError(FORBIDDEN_ERROR, 403),
    };
  }
  return result;
}
