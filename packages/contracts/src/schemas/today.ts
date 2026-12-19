import { z } from "zod";
import { IsoDateTime, Timezone } from "./common.ts";
import { ArticleSummary } from "./articles.ts";

export const TodayStepState = z.enum(["available", "complete", "unavailable"]);

export const Today = z.object({
  /** Learner-local calendar date, `YYYY-MM-DD`. */
  localDate: z.string(),
  status: z.enum(["active", "completed", "skipped"]),
  /** Short, goal-specific description of today's plan. */
  heading: z.string(),
  /** Shown once the day is complete. */
  completionMessage: z.string(),
  primaryArticle: ArticleSummary.nullable(),
  backups: z.array(ArticleSummary),
  steps: z.object({
    reading: z.object({ state: TodayStepState, completedAt: IsoDateTime.nullable() }),
    comprehension: z.object({ state: TodayStepState, completedAt: IsoDateTime.nullable() }),
    wordReview: z.object({
      state: TodayStepState,
      targetCount: z.number().int(),
      completedAt: IsoDateTime.nullable(),
    }),
  }),
  completedSteps: z.number().int(),
  totalSteps: z.number().int(),
  /** What the main button should do. */
  next: z.enum(["start", "continue", "browse", "completed"]),
});
export type Today = z.infer<typeof Today>;

export const TodayQuery = z.object({
  /** Device timezone, e.g. `Europe/Berlin`. */
  timezone: Timezone.optional(),
});

export const Stats = z.object({
  currentStreak: z.number().int(),
  longestStreak: z.number().int(),
  dailyGoal: z.number().int(),
  /** Articles read today toward the daily goal. */
  todayProgress: z.number().int(),
  streakShields: z.number().int(),
  last7Days: z.array(z.object({ date: z.string(), active: z.boolean() })),
  /** Flashcards due now. */
  dueCount: z.number().int(),
});
export type Stats = z.infer<typeof Stats>;
