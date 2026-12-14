"use client";

/**
 * ArticleDictation (Issue #40 — Listening & Dictation Exercise, REF-062 split)
 *
 * Thin composition: data/interaction state lives in useDictationPanel;
 * this file owns only the rendered output.
 *
 * Props:
 *   articleId  — used to lazily warm narration if the Listen tab hasn't been
 *                opened yet.
 *   plainText  — article body as plain text.
 *   active     — true when this panel is the visible tab.
 */

import { type ChangeEvent, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, Headphones, RotateCcw } from "lucide-react";
import { cn } from "@/lib/ui/cn";
import { Button, EmptyState, IconButton, Textarea, Tooltip } from "@/components/ui";
import {
  PanelEmpty,
  PanelError,
  PanelLoading,
} from "@/components/ui/ReaderToolPanelState";
import AiBadge from "@/components/reader/AiBadge";
import {
  useDictationPanel,
  type DictationPhase,
  type DiffToken,
} from "@/components/reader/study/useDictationPanel";

type ArticleDictationProps = {
  articleId: string;
  plainText: string;
  active: boolean;
};

type SentenceNavigatorProps = {
  currentIdx: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
};

type DictationFormProps = {
  typed: string;
  phase: DictationPhase;
  onTyped: (e: ChangeEvent<HTMLTextAreaElement>) => void;
  onCheck: (e: FormEvent) => void;
  onReset: () => void;
};

type ScoreVariant = "good" | "fair" | "poor" | "bad";

function getScoreVariant(accuracy: number): ScoreVariant {
  if (accuracy >= 90) return "good";
  if (accuracy >= 70) return "fair";
  if (accuracy >= 50) return "poor";
  return "bad";
}

function renderDiffToken(tok: DiffToken, index: number) {
  if (tok.status === "correct") {
    return (
      <Tooltip key={index} content="Correct" className="inline">
        <span className="rw-dictate-word rw-dictate-word--correct">
          {tok.word}
        </span>
      </Tooltip>
    );
  }

  if (tok.status === "wrong") {
    return (
      <Tooltip key={index} content={`You typed: "${tok.typed}"`} className="inline">
        <span
          className="rw-dictate-word rw-dictate-word--wrong"
          aria-label={`"${tok.typed}" should be "${tok.word}"`}
        >
          {tok.typed}
          <span className="rw-dictate-correction" aria-hidden>
            {" "}
            → {tok.word}
          </span>
        </span>
      </Tooltip>
    );
  }

  if (tok.status === "missing") {
    return (
      <Tooltip key={index} content="Missed word" className="inline">
        <span
          className="rw-dictate-word rw-dictate-word--missing"
          aria-label={`Missed word: "${tok.word}"`}
        >
          {tok.word}
        </span>
      </Tooltip>
    );
  }

  return (
    <Tooltip key={index} content="Extra word not in original" className="inline">
      <span
        className="rw-dictate-word rw-dictate-word--extra"
        aria-label={`Extra word: "${tok.word}"`}
      >
        {tok.word}
      </span>
    </Tooltip>
  );
}

export default function ArticleDictation({
  articleId,
  plainText,
  active,
}: ArticleDictationProps) {
  const panel = useDictationPanel(articleId, plainText, active);

  if (panel.phase === "warming") {
    return <PanelLoading message="Loading narration…" />;
  }

  if (panel.phase === "fallback") {
    return (
      <EmptyState
        icon={Headphones}
        title="Narration not available"
        description="Audio for this article isn't ready yet. Check back in a few minutes."
      />
    );
  }

  if (panel.phase === "error") {
    return <PanelError message={panel.errorMsg ?? "Could not load narration."} />;
  }

  if (panel.segments.length === 0) {
    return (
      <PanelEmpty
        title="No practisable sentences"
        description="No practisable sentences found in this article."
      />
    );
  }

  return (
    <div className="rw-dictate-panel">
      {/* ── AI badge ── */}
      <div className="mb-[var(--space-3)]">
        <AiBadge />
      </div>

      {/* ── Sentence navigator ── */}
      <SentenceNavigator
        currentIdx={panel.currentIdx}
        total={panel.segments.length}
        onPrev={panel.handlePrev}
        onNext={panel.handleNext}
      />

      {/* ── Play / stop ── */}
      <div className="rw-dictate-controls">
        {panel.phase !== "playing" ? (
          <Button
            variant="primary"
            size="sm"
            onClick={panel.handlePlay}
            aria-label="Play sentence"
          >
            <Headphones size={14} aria-hidden />
            Play sentence
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            onClick={panel.handleStop}
            aria-label="Stop playback"
          >
            Stop
          </Button>
        )}
      </div>

      {/* ── Input form ── */}
      <DictationForm
        typed={panel.typed}
        phase={panel.phase}
        onTyped={panel.handleTyped}
        onCheck={panel.handleCheck}
        onReset={panel.handleReset}
      />

      {/* ── Grading result ── */}
      {panel.phase === "graded" && panel.grade && panel.currentSegment && (
        <div
          className="rw-dictate-result"
          role="region"
          aria-label="Dictation result"
        >
          <ScoreBar accuracy={panel.grade.accuracy} />
          <DiffDisplay
            tokens={panel.grade.tokens}
            reference={panel.currentSegment.text}
          />
        </div>
      )}
    </div>
  );
}

// ─── Presentational sub-components ────────────────────────────────────────────

function SentenceNavigator({
  currentIdx,
  total,
  onPrev,
  onNext,
}: SentenceNavigatorProps) {
  return (
    <div
      className="rw-dictate-stepper"
      role="navigation"
      aria-label="Sentence navigation"
    >
      <IconButton
        size="sm"
        context="reading"
        className="rw-dictate-stepper-btn"
        onClick={onPrev}
        disabled={currentIdx === 0}
        aria-label="Previous sentence"
      >
        <ChevronLeft size={16} aria-hidden />
      </IconButton>
      <span className="rw-dictate-stepper-counter" aria-live="polite">
        {currentIdx + 1} / {total}
      </span>
      <IconButton
        size="sm"
        context="reading"
        className="rw-dictate-stepper-btn"
        onClick={onNext}
        disabled={currentIdx === total - 1}
        aria-label="Next sentence"
      >
        <ChevronRight size={16} aria-hidden />
      </IconButton>
    </div>
  );
}

function DictationForm({
  typed,
  phase,
  onTyped,
  onCheck,
  onReset,
}: DictationFormProps) {
  const isPlaying = phase === "playing";
  const showReset = phase === "typed" || phase === "graded";

  return (
    <form onSubmit={onCheck} className="rw-dictate-form">
      <label htmlFor="dictation-input" className="rw-dictate-label">
        Type what you heard:
      </label>
      <Textarea
        id="dictation-input"
        className="rw-dictate-textarea"
        value={typed}
        onChange={onTyped}
        placeholder="Type the sentence here…"
        rows={3}
        lang="en"
        spellCheck={false}
        autoComplete="off"
        aria-label="Your dictation"
        disabled={isPlaying}
      />
      <div className="rw-dictate-form-row">
        <Button
          type="submit"
          variant="primary"
          size="sm"
          disabled={!typed.trim() || isPlaying}
        >
          Check
        </Button>
        {showReset && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="rw-dictate-reset-btn"
            leadingIcon={<RotateCcw size={13} aria-hidden />}
            onClick={onReset}
            aria-label="Try again"
          >
            Try again
          </Button>
        )}
      </div>
    </form>
  );
}

function ScoreBar({ accuracy }: { accuracy: number }) {
  const variant = getScoreVariant(accuracy);

  return (
    <div className="rw-dictate-score">
      <div
        role="meter"
        aria-label={`Accuracy: ${accuracy}%`}
        aria-valuenow={accuracy}
        aria-valuemin={0}
        aria-valuemax={100}
        className="rw-dictate-score-track"
      >
        <div
          className={cn(
            "rw-dictate-score-fill",
            `rw-dictate-score-fill--${variant}`,
          )}
          style={{ width: `${accuracy}%` }}
        />
      </div>
      <span className="rw-dictate-score-label" aria-hidden>
        {accuracy}%
      </span>
    </div>
  );
}

function DiffDisplay({
  tokens,
  reference,
}: {
  tokens: DiffToken[];
  reference: string;
}) {
  return (
    <div className="rw-dictate-diff" aria-label="Word-level feedback" lang="en">
      <p className="rw-dictate-diff-hint muted">
        Reference: <em>{reference}</em>
      </p>
      <p className="rw-dictate-diff-tokens" aria-live="polite">
        {tokens.map(renderDiffToken)}
      </p>
    </div>
  );
}
