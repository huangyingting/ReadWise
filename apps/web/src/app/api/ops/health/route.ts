import { NextResponse } from "next/server";
import { ApiError, createPublicHandler } from "@/lib/api/handler";
import { getOpsHealthSummary } from "@/lib/observability/ops-health";
import { opsHealthConfig } from "@/lib/runtime-config/maintenance";
import { hasValidBearerToken } from "@/lib/security/request-auth";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "cache-control": "no-store",
};

/**
 * The operations health summary for the scheduled `Ops health` workflow
 * (#1342). Counts, ages, and statuses only; always 200 once authenticated, so
 * the caller reads `status` rather than the HTTP code.
 *
 * @api-auth bearer
 */
export const GET = createPublicHandler({}, async ({ req }) => {
  const config = opsHealthConfig.get();
  if (!config) {
    throw new ApiError(503, "Operations health is not configured.");
  }
  if (!hasValidBearerToken(req, config.secret)) {
    throw new ApiError(401, "Unauthorized");
  }
  return NextResponse.json(await getOpsHealthSummary(), { headers: NO_STORE_HEADERS });
});
