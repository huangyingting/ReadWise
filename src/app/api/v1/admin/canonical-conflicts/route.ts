import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { listCanonicalConflicts } from "@/lib/scraper/incremental/canonical-conflict-query";

/** Canonical-identity conflicts (status defaults to OPEN), with dependent-data counts. */
export const GET = defineV1Route(endpoints.adminListConflicts, async ({ query }) => listCanonicalConflicts(query));
