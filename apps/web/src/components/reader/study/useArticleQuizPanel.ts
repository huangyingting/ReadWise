"use client";

import { buildUrl, endpoints } from "@readwise/contracts";
import { ORIGINAL_LEVEL, type ReadingLevelKey } from "@/lib/article-levels/levels";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  captureOfflineMutationGeneration,
  isOfflineMutationGenerationCurrent,
  submitMutation,
  newClientMutationId,
  type OfflineMutationGeneration,
} from "@/lib/offline/sync-runtime";
import { OFFLINE_ACTOR_HEADER } from "@/lib/offline/offline-sync";
import { currentBrowserLocalDate } from "@/lib/time/browser-local-date";
import { clientErrorMessage } from "@/lib/api/client-fetch";
import { api } from "@/lib/api/web-client";

export type QuizQuestion = {
  question: string;
  options: string[];
  correctIndex: number;
  /** Reading skill (#1302); optional so older cached responses still render. */
  skillTag?: string;
  standardCode?: string;
  /** Answer rationale shown after submission. */
  explanation?: string | null;
};

export type AttemptItem = {
  id: string;
  correctCount: number;
  totalQuestions: number;
  scorePct: number;
  completedAt: string;
};

type QuizResponse = {
  articleId: string;
  questions: QuizQuestion[];
  fallback: boolean;
};

type HistoryResponse = {
  attempts: AttemptItem[];
  best: number | null;
  lastScore: number | null;
  attemptCount: number;
};

type AttemptResponse = {
  attempt: AttemptItem;
  best: number;
};

type SubmittedAnswer = {
  index: number;
  selectedIndex: number | undefined;
};

type AttemptPayload = {
  answers: SubmittedAnswer[];
  clientMutationId: string;
  localDate: string;
  timezone: string;
};

export type SavedNote = "idle" | "saving" | "saved" | "failed" | "queued";

export type UseArticleQuizPanelResult = {
  loading: boolean;
  loaded: boolean;
  error: string | null;
  fallback: boolean;
  questions: QuizQuestion[];
  answers: Record<number, number>;
  submitted: boolean;
  score: number;
  scorePct: number;
  allAnswered: boolean;
  attempts: AttemptItem[];
  best: number | null;
  bestAttemptId: string | null;
  savedNote: SavedNote;
  isNewBest: boolean;
  selectAnswer: (questionIndex: number, optionIndex: number) => void;
  handleSubmit: () => void;
  handleRetry: () => void;
};

const QUIZ_LOAD_ERROR = "Could not load quiz";
const ATTEMPT_SUBMIT_ERROR = "failed";

function countCorrectAnswers(
  questions: QuizQuestion[],
  answers: Record<number, number>,
): number {
  return questions.reduce(
    (total, q, i) => (answers[i] === q.correctIndex ? total + 1 : total),
    0,
  );
}

function buildSubmittedAnswers(
  questions: QuizQuestion[],
  answers: Record<number, number>,
): SubmittedAnswer[] {
  return questions.map((_, i) => ({
    index: i,
    selectedIndex: answers[i],
  }));
}

/**
 * useArticleQuizPanel
 *
 * Data + interaction hook for the quiz study panel. Handles:
 *   - One-shot lazy fetch of quiz questions on first mount
 *   - Silent history fetch on first mount
 *   - Answer selection state
 *   - Check-answers submission with idempotency key
 *   - Offline queue fallback (RW-042)
 *   - Best-score tracking, saved note, retry/reset
 */
export function useArticleQuizPanel(
  articleId: string,
  levelKey: ReadingLevelKey = ORIGINAL_LEVEL,
): UseArticleQuizPanelResult {
  // Level-scoped quiz (#1303): adapted levels have their own questions.
  const level = levelKey === ORIGINAL_LEVEL ? undefined : levelKey;
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fallback, setFallback] = useState(false);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);

  const [attempts, setAttempts] = useState<AttemptItem[]>([]);
  const [best, setBest] = useState<number | null>(null);
  const [savedNote, setSavedNote] = useState<SavedNote>("idle");
  const [isNewBest, setIsNewBest] = useState(false);

  const hasFetched = useRef(false);
  /** True after the attempt POST has fired for the current completion cycle. */
  const recordedRef = useRef(false);

  useEffect(() => {
    if (hasFetched.current) return;
    hasFetched.current = true;
    void loadQuiz();
    void loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const score = useMemo(() => {
    if (!submitted) return 0;
    return countCorrectAnswers(questions, answers);
  }, [submitted, questions, answers]);

  const bestAttemptId = useMemo(() => {
    if (best === null || attempts.length === 0) return null;
    for (let i = attempts.length - 1; i >= 0; i--) {
      if (attempts[i].scorePct === best) return attempts[i].id;
    }
    return null;
  }, [attempts, best]);

  async function loadQuiz() {
    setLoading(true);
    setError(null);
    try {
      const data: QuizResponse = await api.call(endpoints.getArticleQuiz, { params: { id: articleId }, query: { level } });
      setQuestions(data.questions);
      setFallback(data.fallback);
      setLoaded(true);
    } catch (err) {
      setError(clientErrorMessage(err, QUIZ_LOAD_ERROR));
    } finally {
      setLoading(false);
    }
  }

  async function loadHistory() {
    try {
      const data: HistoryResponse = await api.call(endpoints.getQuizHistory, { params: { id: articleId } });
      setAttempts(data.attempts);
      setBest(data.best);
    } catch {
      // silent — history is best-effort context; not required for grading
    }
  }

  const selectAnswer = useCallback(
    (questionIndex: number, optionIndex: number) => {
      if (submitted) return;
      setAnswers((prev) => ({ ...prev, [questionIndex]: optionIndex }));
    },
    [submitted],
  );

  function handleSubmit() {
    setSubmitted(true);

    if (recordedRef.current || questions.length === 0 || fallback) return;
    recordedRef.current = true;
    setSavedNote("saving");

    const priorBest = best;

    const generation = captureOfflineMutationGeneration();
    const clientMutationId = newClientMutationId();
    const endpoint = buildUrl(endpoints.submitQuizAttempt, { params: { id: articleId }, query: { level } });
    const payload = {
      answers: buildSubmittedAnswers(questions, answers),
      clientMutationId,
      ...currentBrowserLocalDate(),
    };

    recordAttempt(
      endpoint,
      payload,
      clientMutationId,
      priorBest,
      generation,
    );
  }

  function recordAttempt(
    endpoint: string,
    payload: AttemptPayload,
    clientMutationId: string,
    priorBest: number | null,
    generation: OfflineMutationGeneration,
  ) {
    if (
      !generation.actorId ||
      !isOfflineMutationGenerationCurrent(generation)
    ) {
      setSavedNote("failed");
      return;
    }
    fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-client-mutation-id": clientMutationId,
        [OFFLINE_ACTOR_HEADER]: generation.actorId,
      },
      body: JSON.stringify(payload),
    })
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(ATTEMPT_SUBMIT_ERROR)),
      )
      .then((data: AttemptResponse) => {
        setSavedNote("saved");
        setAttempts((prev) => [data.attempt, ...prev]);
        setBest(data.best);
        setIsNewBest(priorBest === null || data.attempt.scorePct > priorBest);
      })
      .catch(() => {
        void submitMutation({
          type: "quiz.attempt",
          endpoint,
          method: "POST",
          body: payload,
          clientMutationId,
          generation,
        }).then((res) => {
          setSavedNote(res.queued ? "queued" : "failed");
        });
      });
  }

  function handleRetry() {
    setSubmitted(false);
    setAnswers({});
    recordedRef.current = false;
    setSavedNote("idle");
    setIsNewBest(false);
  }

  const allAnswered =
    questions.length > 0 &&
    questions.every((_, i) => answers[i] !== undefined);

  const scorePct =
    submitted && questions.length > 0
      ? Math.round((score / questions.length) * 100)
      : 0;

  return {
    loading,
    loaded,
    error,
    fallback,
    questions,
    answers,
    submitted,
    score,
    scorePct,
    allAnswered,
    attempts,
    best,
    bestAttemptId,
    savedNote,
    isNewBest,
    selectAnswer,
    handleSubmit,
    handleRetry,
  };
}
