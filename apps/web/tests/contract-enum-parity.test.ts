/**
 * Wire enums in `@readwise/contracts` restate server-side domain constants so
 * native clients do not import server code. These tests keep the two in step:
 * a value added on the server must be added to the contract (and vice versa).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CanonicalConflictStatus,
  ContentReportStatus,
  CrawlCandidateStatus,
  DiscoverySourceLifecycleMode,
  MembershipRole,
} from "@prisma/client";
import * as contracts from "@readwise/contracts";
import { ACTIVE_ROLES } from "@/lib/access/rbac";
import { CATEGORIES } from "@/lib/taxonomy/categories";
import { SUPPORTED_LANGUAGES } from "@/lib/translation/supported-languages";
import { FEATURE_KEYS } from "@/lib/processing/registry";
import { JOB_ACTIONS } from "@/lib/jobs/admin-commands";
import { MATURITY_BANDS } from "@/lib/article-library/maturity";
import { REVIEW_STATES } from "@/lib/article-library/review";
import { TAKEDOWN_STATES } from "@/lib/article-library/takedown";
import { SERIES_STATUSES } from "@/lib/engagement/series";
import { TEXT_SET_VISIBILITIES } from "@/lib/classroom/text-sets";
import { PLACEMENT_SEED_LEVELS } from "@/lib/learning/placement";
import { LIFECYCLE_ACTIONS } from "@/lib/scraper/incremental/lifecycle-action-meta";
import { CANDIDATE_REVIEW_ACTIONS } from "@/lib/scraper/incremental/candidate-review-policy";
import { BACKFILL_CONTROL_ACTIONS } from "@/lib/scraper/incremental/backfill-policy";
import { BACKFILL_RUN_STATUSES } from "@/lib/scraper/incremental/backfill-query";
import { REVIEW_QUEUE_STATUSES } from "@/lib/scraper/incremental/candidate-review-ui";
import { TRIGGER_MODES } from "@/lib/scraper/incremental/trigger-mode";

const sorted = (values: Iterable<string>) => [...values].sort();

const PAIRS: Array<[string, readonly string[], readonly string[]]> = [
  ["account roles", contracts.ACCOUNT_ROLES, ACTIVE_ROLES],
  ["membership roles", contracts.MEMBERSHIP_ROLES, Object.values(MembershipRole)],
  ["processing features", contracts.PROCESSING_FEATURES, FEATURE_KEYS],
  ["job actions", contracts.JOB_ACTIONS, JOB_ACTIONS],
  ["maturity bands", contracts.ARTICLE_MATURITY_BANDS, MATURITY_BANDS],
  ["review states", contracts.REVIEW_STATES, REVIEW_STATES],
  ["takedown states", contracts.TAKEDOWN_STATES, TAKEDOWN_STATES],
  ["series statuses", contracts.SERIES_STATUSES, SERIES_STATUSES],
  ["text set visibilities", contracts.TEXT_SET_VISIBILITIES, TEXT_SET_VISIBILITIES],
  ["placement seed levels", contracts.PLACEMENT_SEED_LEVELS, PLACEMENT_SEED_LEVELS],
  ["report statuses", contracts.REPORT_STATUSES, Object.values(ContentReportStatus)],
  ["candidate statuses", contracts.CANDIDATE_STATUSES, Object.values(CrawlCandidateStatus)],
  ["conflict statuses", contracts.CONFLICT_STATUSES, Object.values(CanonicalConflictStatus)],
  ["lifecycle modes", contracts.LIFECYCLE_MODES, Object.values(DiscoverySourceLifecycleMode)],
  ["lifecycle actions", contracts.LIFECYCLE_ACTIONS, LIFECYCLE_ACTIONS],
  ["candidate review actions", contracts.CANDIDATE_REVIEW_ACTIONS, CANDIDATE_REVIEW_ACTIONS],
  ["backfill control actions", contracts.BACKFILL_CONTROL_ACTIONS, BACKFILL_CONTROL_ACTIONS],
  ["backfill run statuses", contracts.BACKFILL_RUN_STATUSES, BACKFILL_RUN_STATUSES],
  ["review queue statuses", contracts.REVIEW_QUEUE_STATUSES, REVIEW_QUEUE_STATUSES],
  ["trigger modes", contracts.TRIGGER_MODES, TRIGGER_MODES],
];

for (const [name, wire, domain] of PAIRS) {
  test(`contract ${name} match the server's`, () => {
    assert.deepEqual(sorted(wire), sorted(domain));
  });
}

test("topic categories and translation languages come from the contract", () => {
  assert.deepEqual(
    CATEGORIES.map(({ slug, label }) => ({ slug, label })),
    contracts.TOPIC_CATEGORIES.map(({ slug, label }) => ({ slug, label })),
  );
  assert.deepEqual(SUPPORTED_LANGUAGES, contracts.TRANSLATION_LANGUAGES.map((language) => ({ ...language })));
});
