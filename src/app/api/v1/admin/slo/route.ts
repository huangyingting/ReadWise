import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { evaluateSlos, SLI_CATALOG } from "@/lib/observability/slo";

/** The SLI catalog and the current evaluation of every indicator. */
export const GET = defineV1Route(endpoints.adminGetSlo, () => ({ catalog: SLI_CATALOG, report: evaluateSlos() }));
