/**
 * Web versus app usage (#1346). Pure: operates on (client, user) and
 * (client, type) aggregates; events from before clients were recorded, or
 * written outside a request, count as "unknown".
 */
import { ANALYTICS_EVENT_TYPES } from "@/lib/analytics/events/catalog";

const T = ANALYTICS_EVENT_TYPES;

export const PLATFORM_LABELS: Record<string, string> = {
  web: "Web",
  ios: "iPhone app",
  android: "Android app",
  other: "Other app",
  unknown: "Unknown",
};
const PLATFORM_ORDER = Object.keys(PLATFORM_LABELS);

/** The events compared across platforms, in display order. */
export const PLATFORM_EVENTS: readonly { key: string; label: string }[] = [
  { key: T.articleView, label: "Article views" },
  { key: T.lookup, label: "Lookups" },
  { key: T.saveWord, label: "Words saved" },
  { key: T.translationUse, label: "Translations" },
  { key: T.tutorUse, label: "Tutor" },
  { key: T.quizComplete, label: "Quizzes" },
  { key: T.studyReview, label: "Reviews" },
];

export type PlatformRow = {
  client: string;
  label: string;
  /** Distinct learners with any event from this platform. */
  activeLearners: number;
  /** Event counts keyed by {@link PLATFORM_EVENTS} key. */
  events: Record<string, number>;
};

export type ClientUserStat = { client: string | null; userId: string | null };
export type ClientTypeStat = { client: string | null; type: string; count: number };

function platformOf(client: string | null): string {
  return client && client in PLATFORM_LABELS ? client : "unknown";
}

/** One row per platform that has any activity, in a fixed order. */
export function computePlatformBreakdown(users: ClientUserStat[], events: ClientTypeStat[]): PlatformRow[] {
  const learners = new Map<string, Set<string>>();
  for (const row of users) {
    if (!row.userId) continue;
    const platform = platformOf(row.client);
    if (!learners.has(platform)) learners.set(platform, new Set());
    learners.get(platform)!.add(row.userId);
  }
  const counts = new Map<string, Record<string, number>>();
  const tracked = new Set(PLATFORM_EVENTS.map((event) => event.key));
  for (const row of events) {
    if (!tracked.has(row.type)) continue;
    const platform = platformOf(row.client);
    const byType = counts.get(platform) ?? {};
    byType[row.type] = (byType[row.type] ?? 0) + row.count;
    counts.set(platform, byType);
  }
  return PLATFORM_ORDER.filter((platform) => learners.has(platform) || counts.has(platform)).map((platform) => ({
    client: platform,
    label: PLATFORM_LABELS[platform]!,
    activeLearners: learners.get(platform)?.size ?? 0,
    events: Object.fromEntries(PLATFORM_EVENTS.map((event) => [event.key, counts.get(platform)?.[event.key] ?? 0])),
  }));
}
