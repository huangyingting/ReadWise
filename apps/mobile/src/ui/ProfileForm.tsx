import { useState } from "react";
import { CEFR_LEVELS, TOPIC_CATEGORIES, type Level } from "@readwise/contracts";
import { ChoiceChips } from "./ChoiceChips";
import { AppText, Button, Stack } from "./primitives";

const DAILY_GOALS = [1, 2, 3, 5] as const;
const LEVEL_HINTS: Record<Level, string> = {
  A1: "Beginner",
  A2: "Elementary",
  B1: "Intermediate",
  B2: "Upper intermediate",
  C1: "Advanced",
  C2: "Proficient",
};

export type ProfileFormValue = { level: Level | null; topics: string[]; dailyGoal: number };

/** Level, topics, and daily goal — shared by onboarding and profile settings. */
export function ProfileForm({
  initial,
  submitLabel,
  saving,
  error,
  onSubmit,
  onPlacement,
}: {
  initial: ProfileFormValue;
  submitLabel: string;
  saving: boolean;
  error: string | null;
  onSubmit: (value: ProfileFormValue & { level: Level }) => void;
  onPlacement?: () => void;
}) {
  const [level, setLevel] = useState<Level | null>(initial.level);
  const [topics, setTopics] = useState<string[]>(initial.topics);
  const [dailyGoal, setDailyGoal] = useState<number>(initial.dailyGoal);

  return (
    <Stack gap={5}>
      <Stack gap={2}>
        <AppText variant="heading">Your English level</AppText>
        <ChoiceChips
          label="English level"
          options={CEFR_LEVELS.map((value) => ({ value, label: `${value} · ${LEVEL_HINTS[value]}` }))}
          selected={level ? [level] : []}
          onToggle={setLevel}
        />
        {onPlacement ? <Button label="Not sure? Take a quick check" variant="ghost" onPress={onPlacement} /> : null}
      </Stack>
      <Stack gap={2}>
        <AppText variant="heading">Topics you enjoy</AppText>
        <ChoiceChips
          label="Topics"
          multiple
          options={TOPIC_CATEGORIES.map((topic) => ({ value: topic.slug, label: topic.label }))}
          selected={topics}
          onToggle={(slug) => setTopics((prev) => (prev.includes(slug) ? prev.filter((t) => t !== slug) : [...prev, slug]))}
        />
      </Stack>
      <Stack gap={2}>
        <AppText variant="heading">Articles per day</AppText>
        <ChoiceChips
          label="Daily goal"
          options={DAILY_GOALS.map((value) => ({ value, label: String(value) }))}
          selected={[dailyGoal]}
          onToggle={setDailyGoal}
        />
      </Stack>
      {error ? <AppText tone="danger">{error}</AppText> : null}
      <Button
        label={submitLabel}
        disabled={level === null}
        loading={saving}
        onPress={() => level && onSubmit({ level, topics, dailyGoal })}
      />
    </Stack>
  );
}
