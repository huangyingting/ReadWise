import { z } from "zod";
import { Level } from "./common.ts";
import { UserSummary } from "./auth.ts";

export const LearnerProfile = z.object({
  level: Level.nullable(),
  dailyGoal: z.number().int(),
  topics: z.array(z.string()),
  timezone: z.string().nullable(),
  goalPath: z.string().nullable(),
  onboarded: z.boolean(),
});

export const Me = z.object({
  user: UserSummary,
  /** Null until the learner completes onboarding. */
  profile: LearnerProfile.nullable(),
});
export type Me = z.infer<typeof Me>;
