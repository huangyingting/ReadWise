/**
 * Server-side quiz grading (data-integrity fix, #237).
 *
 * Pure, dependency-free logic so it can be unit-tested without the AI/prisma
 * import chain that `@/lib/learning/quiz` pulls in. The client submits ONLY its selected
 * option indices — never a self-reported score — and the server derives the
 * authoritative `correctCount` from the cached `QuizQuestion.correctIndex`
 * values, so a forged count cannot inflate mastery/leveling.
 */
import type { QuizQuestion } from "@/lib/learning/quiz";

/** A single client-submitted answer: which question (by 0-based index) and the chosen option. */
export type SubmittedAnswer = {
  index: number;
  selectedIndex: number;
};

/** Outcome of one graded question, in question order (#1302). */
export type GradedAnswer = {
  questionIndex: number;
  questionId: string | null;
  skillTag: QuizQuestion["skillTag"];
  selectedIndex: number;
  correct: boolean;
};

type QuizGradeResult = {
  correctCount: number;
  total: number;
  answers: GradedAnswer[];
};

/** Controlled client-validation failure raised only by this pure grader. */
export class QuizGradingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuizGradingError";
  }
}

function assertAnswerCount(questions: QuizQuestion[], answers: SubmittedAnswer[]): void {
  if (questions.length === 0) {
    throw new QuizGradingError("No quiz questions to grade");
  }
  if (answers.length !== questions.length) {
    throw new QuizGradingError("Submitted answers do not match the quiz");
  }
}

function assertKnownQuestionIndex(index: number, totalQuestions: number): void {
  if (!Number.isInteger(index) || index < 0 || index >= totalQuestions) {
    throw new QuizGradingError("Unknown question index");
  }
}

function assertUniqueQuestionIndex(index: number, seen: Set<number>): void {
  if (seen.has(index)) {
    throw new QuizGradingError("Duplicate answer for a question");
  }
  seen.add(index);
}

/**
 * Grades a set of client-submitted answers against the canonical cached quiz
 * questions for an article (the source of truth for `correctIndex`).
 *
 * Throws a controlled {@link QuizGradingError} (mapped to a 400 by the route)
 * when the submission does not line up with the cached quiz: empty quiz, wrong
 * number of answers, an out-of-range question index, or a duplicate answer for
 * the same question.
 */
export function gradeQuizAnswers(
  questions: QuizQuestion[],
  answers: SubmittedAnswer[],
): QuizGradeResult {
  assertAnswerCount(questions, answers);

  const seen = new Set<number>();
  const graded: GradedAnswer[] = [];
  for (const answer of answers) {
    assertKnownQuestionIndex(answer.index, questions.length);
    assertUniqueQuestionIndex(answer.index, seen);

    const question = questions[answer.index];
    graded.push({
      questionIndex: answer.index,
      questionId: question.id,
      skillTag: question.skillTag,
      selectedIndex: answer.selectedIndex,
      correct: answer.selectedIndex === question.correctIndex,
    });
  }
  graded.sort((a, b) => a.questionIndex - b.questionIndex);

  return {
    correctCount: graded.filter((answer) => answer.correct).length,
    total: questions.length,
    answers: graded,
  };
}
