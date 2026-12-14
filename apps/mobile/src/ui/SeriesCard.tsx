import type { ReadingSeries } from "@readwise/contracts";
import { AppText, Badge, Button, Card, Inline } from "./primitives";
import { count } from "@/lib/count";

function levelRange(series: ReadingSeries): string | null {
  const { targetLevelMin: min, targetLevelMax: max } = series;
  if (min && max) return min === max ? min : `${min}–${max}`;
  return min ?? max ?? null;
}

export function SeriesCard({
  series,
  busy,
  onToggle,
}: {
  series: ReadingSeries;
  busy: boolean;
  onToggle: (enroll: boolean) => void;
}) {
  const enrollment = series.enrollment;
  const enrolled = enrollment !== null && enrollment.status !== "completed";
  const range = levelRange(series);
  return (
    <Card>
      <Inline>
        {range ? <Badge label={range} tone="primary" /> : null}
        {enrollment?.status === "completed" ? <Badge label="Completed" tone="success" /> : null}
        {enrolled ? <Badge label={`${Math.min(enrollment.nextIndex, series.articleCount)}/${series.articleCount} read`} /> : null}
      </Inline>
      <AppText variant="heading">{series.title}</AppText>
      {series.description ? <AppText muted numberOfLines={3}>{series.description}</AppText> : null}
      <AppText variant="caption" muted>
        {count(series.articleCount, "article")}
      </AppText>
      <Button
        label={enrolled ? "Leave series" : "Start series"}
        variant={enrolled ? "ghost" : "secondary"}
        loading={busy}
        onPress={() => onToggle(!enrolled)}
      />
    </Card>
  );
}
