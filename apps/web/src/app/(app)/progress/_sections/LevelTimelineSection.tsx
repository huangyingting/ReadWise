/**
 * LevelTimelineSection — CEFR progression timeline; renders only when the
 * user has a current level (REF-059).
 */
import { Card } from "@/components/ui/Card";
import LevelTimeline from "@/components/progress/LevelTimeline";
import type { LevelEntry } from "@/lib/engagement/progress-helpers";
import type { EnglishLevel } from "@/lib/profile/option-registries";

const HEADING_ID = "timeline-h";
const HEADING_CLASS_NAME =
  "font-[family-name:var(--font-display)] font-semibold text-[length:var(--type-section-title)] text-text mb-[var(--space-3)]";

interface LevelTimelineSectionProps {
  levelHistory: LevelEntry[];
  currentLevel: EnglishLevel | null;
}

export function LevelTimelineSection({ levelHistory, currentLevel }: LevelTimelineSectionProps) {
  if (!currentLevel) return null;

  return (
    <section aria-labelledby={HEADING_ID}>
      <h2 id={HEADING_ID} className={HEADING_CLASS_NAME}>
        Level progression
      </h2>
      <Card>
        <LevelTimeline history={levelHistory} currentLevel={currentLevel} />
      </Card>
    </section>
  );
}
