import { NextResponse } from "next/server";
import { endpoints } from "@readwise/contracts";
import { defineV1FileRoute } from "@/lib/api-v1/define-route";
import { exportUserData } from "@/lib/account-lifecycle";
import { AUDIT_ACTIONS } from "@/lib/security/audit";

/** The caller's personal-data export as a JSON download (audited). */
export const GET = defineV1FileRoute(endpoints.exportAccount, async ({ req, session, requestId }) => {
  const userId = session.user.id;
  const data = await exportUserData(userId, {
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.accountExport,
    targetType: "account",
    targetId: userId,
    metadata: { format: "json" },
  });
  const now = new Date();
  const filename = `readwise-data-export-${now.toISOString().slice(0, 10)}.json`;
  return new NextResponse(JSON.stringify({ exportedAt: now.toISOString(), data }, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
});
