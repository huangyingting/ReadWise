/**
 * The learner's own account: profile and onboarding, placement, level
 * recommendations, authentication methods, data export and deletion, reminder
 * and push settings, content reports, and speech tokens.
 */
import { z } from "zod";
import { CEFR_LEVELS } from "./common.ts";

// ---- profile ----------------------------------------------------------------

/**
 * Profile fields. The server additionally validates controlled values (age
 * ranges, genders, topic slugs, goal paths) against its registries.
 */
export const ProfileBody = z.object({
  englishLevel: z.enum(CEFR_LEVELS),
  ageRange: z.string().max(40).nullish(),
  gender: z.string().max(40).nullish(),
  topics: z.array(z.string().max(80)).max(50).nullish(),
  /** Articles per day; omitted leaves it unchanged. */
  dailyGoal: z.number().int().nullish(),
  /** Reading-strategy path; `null` clears it, omitted leaves it unchanged. */
  goalPath: z.string().max(40).nullish(),
});
export type ProfileBody = z.input<typeof ProfileBody>;

// ---- placement --------------------------------------------------------------

export const PLACEMENT_SEED_LEVELS = ["A2", "B1", "B2"] as const;
export const PlacementQuery = z.object({ seedLevel: z.enum(PLACEMENT_SEED_LEVELS) });
export const PlacementPassage = z.union([
  z.object({
    available: z.literal(true),
    passage: z.object({
      articleId: z.string(),
      seedLevel: z.enum(PLACEMENT_SEED_LEVELS),
      title: z.string(),
      excerpt: z.string().nullable(),
      wordCount: z.number(),
      questions: z.array(
        z.object({ id: z.string(), question: z.string(), options: z.array(z.string()), correctIndex: z.number() }),
      ),
    }),
  }),
  /** No eligible passage: skip placement gracefully. */
  z.object({ available: z.literal(false) }),
]);
export type PlacementPassage = z.infer<typeof PlacementPassage>;

/** Structured outcome only: counts and controlled levels, never text. */
export const PlacementAttemptBody = z.object({
  articleId: z.string().trim().min(1).max(200),
  correctCount: z.number().int().min(0).max(50),
  totalCount: z.number().int().min(0).max(50),
  lookupCount: z.number().int().min(0).max(100_000),
  seedLevel: z.enum(PLACEMENT_SEED_LEVELS),
  skipped: z.boolean().nullish(),
  attempt: z.enum(["initial", "retake"]).nullish(),
});
export const PlacementResult = z.object({
  ok: z.literal(true),
  recommendedLevel: z.enum(CEFR_LEVELS),
  skipped: z.boolean(),
});

// ---- level recommendation ---------------------------------------------------

export const LevelRecommendation = z.object({
  suggestion: z.enum(["up", "down", "hold"]),
  /** 0–1. */
  confidence: z.number(),
  /** `explanation` joined into one sentence. */
  rationale: z.string(),
  explanation: z.array(z.string()),
  /** The level to move to, or null when holding. */
  targetLevel: z.enum(CEFR_LEVELS).nullable(),
  recommendedLevel: z.enum(CEFR_LEVELS),
  currentLevel: z.enum(CEFR_LEVELS),
});
export type LevelRecommendation = z.infer<typeof LevelRecommendation>;

// ---- authentication methods -------------------------------------------------

export const AuthMethods = z.object({
  hasPassword: z.boolean(),
  /** Linked sign-in providers, e.g. `google`. */
  providers: z.array(z.string()),
});
export const SetPasswordBody = z.object({
  /** Required when a password already exists. */
  currentPassword: z.string().min(1).max(128).nullish(),
  password: z.string().min(12).max(128),
});
export const PasswordSet = z.object({ ok: z.literal(true), created: z.boolean() });

// ---- reminders and push -----------------------------------------------------

const Hour = z.number().int().min(0).max(23).nullable();
export const ReminderPreference = z.object({
  enabled: z.boolean(),
  preferredHour: Hour,
  quietHoursStart: Hour,
  quietHoursEnd: Hour,
  timezone: z.string().nullable(),
});
export type ReminderPreference = z.infer<typeof ReminderPreference>;
export const ReminderPreferenceEnvelope = z.object({ preference: ReminderPreference });
/** Partial update; quiet hours must be set (or cleared) together. */
export const ReminderPreferenceBody = z.object({
  enabled: z.boolean().optional(),
  preferredHour: z.number().nullable().optional(),
  quietHoursStart: z.number().nullable().optional(),
  quietHoursEnd: z.number().nullable().optional(),
  timezone: z.string().max(64).nullable().optional(),
});
export type ReminderPreferenceBody = z.input<typeof ReminderPreferenceBody>;

export const PushSubscriptionBody = z.object({
  endpoint: z.string().trim().min(1).max(2048),
  p256dh: z.string().trim().min(1).max(256),
  auth: z.string().trim().min(1).max(128),
});
export const PushEndpointBody = z.object({ endpoint: z.string().trim().min(1).max(2048) });
export const VapidPublicKey = z.union([
  z.object({ configured: z.literal(true), publicKey: z.string() }),
  z.object({ configured: z.literal(false) }),
]);

// ---- speech token -----------------------------------------------------------

export const SpeechToken = z.union([
  /** Short-lived (~10 min) Azure Speech token; the server key never leaves the server. */
  z.object({ configured: z.literal(true), token: z.string(), region: z.string() }),
  z.object({ configured: z.literal(false) }),
]);

// ---- content reports --------------------------------------------------------

export const REPORT_REASONS = [
  "RIGHTS_COPYRIGHT",
  "UNSAFE_CONTENT",
  "EXTRACTION_BROKEN",
  "WRONG_LEVEL",
  "INACCURATE_AI",
  "CLASSROOM_CONCERN",
  "OTHER",
] as const;
export const ContentReportBody = z.object({
  articleId: z.string().trim().min(1).max(200),
  reason: z.enum(REPORT_REASONS),
  note: z.string().trim().max(500).nullish(),
});
export const ContentReportCreated = z.object({ ok: z.literal(true), reportId: z.string() });

// ---- client error reports ---------------------------------------------------

/** Browser/app runtime errors. The server scrubs and keeps only safe metadata. */
export const ClientErrorBody = z.object({
  message: z.string().trim().min(1).max(2000),
  source: z.string().trim().max(100).nullish(),
  stack: z.string().max(8000).nullish(),
  url: z.string().trim().max(2000).nullish(),
});
