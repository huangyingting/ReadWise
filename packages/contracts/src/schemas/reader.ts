/**
 * Reader tools on an article: highlights, quizzes, AI helpers (translation,
 * grammar, tutor, vocabulary, tags, lesson scaffolds), narration, offline
 * copies, reading time, difficulty votes, classroom context, and writing.
 */
import { z } from "zod";
import { AiFallbackFields, IsoDateTime, LocalTimeFields, ReadingLevelKey } from "./common.ts";

// ---- highlights -------------------------------------------------------------

const Offset = z.number().int().min(0).max(10_000_000);
const HIGHLIGHT_NOTE_MAX = 2000;

export const ArticleHighlight = z.object({
  id: z.string(),
  quote: z.string(),
  startOffset: z.number(),
  endOffset: z.number(),
  prefix: z.string(),
  suffix: z.string(),
  note: z.string().nullable(),
  color: z.string().nullable(),
  levelKey: z.string(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type ArticleHighlight = z.infer<typeof ArticleHighlight>;

export const AnnotatedHighlight = ArticleHighlight.extend({
  /** The anchor no longer matches the current text exactly. */
  stale: z.boolean(),
  anchorStatus: z.enum(["missing", "valid", "moved"]),
  suggestedStartOffset: z.number().optional(),
  suggestedEndOffset: z.number().optional(),
});
export type AnnotatedHighlight = z.infer<typeof AnnotatedHighlight>;

export const ArticleHighlightList = z.object({ highlights: z.array(AnnotatedHighlight) });

export const CreateHighlightBody = z.object({
  quote: z.string().trim().min(1).max(10_000),
  startOffset: Offset,
  endOffset: Offset.min(1),
  prefix: z.string().trim().max(256).nullish(),
  suffix: z.string().trim().max(256).nullish(),
  note: z.string().trim().max(HIGHLIGHT_NOTE_MAX).nullish(),
  color: z.string().trim().min(1).max(20).nullish(),
});
export const HighlightEnvelope = z.object({ highlight: ArticleHighlight });

/** Highlights are addressed by their anchor within a level. */
export const HighlightAnchor = z.object({ startOffset: Offset, endOffset: Offset.min(1) });
export const HighlightAnchorQuery = z.object({
  level: ReadingLevelKey.default("original"),
  startOffset: z.coerce.number<number>().int().min(0).max(10_000_000),
  endOffset: z.coerce.number<number>().int().min(1).max(10_000_000),
});

export const UpdateHighlightBody = HighlightAnchor.extend({
  note: z.string().trim().max(HIGHLIGHT_NOTE_MAX).nullish(),
  color: z.string().trim().max(20).nullish(),
  /** The note the client last saw; a mismatch reports `conflict: true`. */
  baseNote: z.string().trim().max(HIGHLIGHT_NOTE_MAX).nullish(),
});
export const UpdatedHighlight = z.object({ highlight: ArticleHighlight, conflict: z.boolean() });

/** Update by highlight id; `baseUpdatedAt` enables conflict-aware note merging. */
export const UpdateHighlightByIdBody = z.object({
  note: z.string().trim().max(HIGHLIGHT_NOTE_MAX).nullish(),
  color: z.string().trim().max(20).nullish(),
  baseUpdatedAt: z.string().max(40).nullish(),
});

export const HighlightReviewCard = z.object({
  cardId: z.string(),
  dueAt: IsoDateTime.nullable(),
  /** False when the passage already had a card (its schedule is unchanged). */
  created: z.boolean(),
});

// ---- quiz -------------------------------------------------------------------

export const QuizQuestion = z.object({
  id: z.string(),
  question: z.string(),
  options: z.array(z.string()),
  correctIndex: z.number(),
  skillTag: z.string(),
  standardCode: z.string(),
  explanation: z.string().nullable(),
});
export type QuizQuestion = z.infer<typeof QuizQuestion>;

export const ArticleQuiz = z.object({
  articleId: z.string(),
  levelKey: ReadingLevelKey,
  questions: z.array(QuizQuestion),
  ...AiFallbackFields,
});
export type ArticleQuiz = z.infer<typeof ArticleQuiz>;

export const QuizAttemptBody = z.object({
  answers: z
    .array(z.object({ index: z.number().int().min(0).max(1000), selectedIndex: z.number().int().min(0).max(1000) }))
    .max(1000),
  /** Idempotency key for offline replays. */
  clientMutationId: z.string().trim().min(1).max(100).nullish(),
  ...LocalTimeFields,
});

export const QuizAttempt = z.object({
  id: z.string(),
  correctCount: z.number(),
  totalQuestions: z.number(),
  scorePct: z.number(),
  completedAt: IsoDateTime,
});
export type QuizAttempt = z.infer<typeof QuizAttempt>;

export const QuizAttemptResult = z.object({ attempt: QuizAttempt, best: z.number() });
export const QuizHistory = z.object({
  attempts: z.array(QuizAttempt),
  best: z.number().nullable(),
  lastScore: z.number().nullable(),
  attemptCount: z.number(),
});
export type QuizHistory = z.infer<typeof QuizHistory>;

// ---- AI helpers -------------------------------------------------------------

/** Target languages a reader can translate an article into. */
export const TRANSLATION_LANGUAGES = [
  { code: "zh-Hans", label: "Chinese (Simplified)" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "pt", label: "Portuguese" },
  { code: "ar", label: "Arabic" },
  { code: "hi", label: "Hindi" },
  { code: "ru", label: "Russian" },
] as const;

export const TranslateBody = z.object({ lang: z.string().trim().min(1).max(20) });
export const ArticleTranslation = z.object({
  lang: z.string(),
  languageLabel: z.string(),
  /** Translated, sanitized article HTML. */
  content: z.string(),
  cached: z.boolean(),
  ...AiFallbackFields,
});

export const TranslateSentenceBody = z.object({
  text: z.string().trim().min(1).max(1000),
  lang: z.string().trim().min(1).max(20),
});
export const SentenceTranslation = z.object({ translation: z.string().nullable(), ...AiFallbackFields });

export const GrammarBody = z.object({
  phrase: z.string().trim().min(1).max(200),
  contextSentence: z.string().trim().max(500).nullish(),
});
export const GrammarExplanation = z.object({ explanation: z.string().nullable(), ...AiFallbackFields });

export const TutorMessage = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  createdAt: IsoDateTime,
});
export const TutorConversation = z.object({ messages: z.array(TutorMessage) });
export const TutorBody = z.object({
  question: z.string().trim().min(1).max(1000),
  /** The paragraph being read (article text only), for grounding. */
  paragraphContext: z.string().trim().max(500).nullish(),
});
export const TutorAnswer = z.object({ answer: z.string(), messages: z.array(TutorMessage), ...AiFallbackFields });

export const ArticleVocabulary = z.object({
  articleId: z.string(),
  items: z.array(
    z.object({
      word: z.string(),
      explanation: z.string(),
      example: z.string(),
      saved: z.boolean(),
      frequencyTier: z.enum(["top1k", "top5k", "academic"]).nullable(),
    }),
  ),
  ...AiFallbackFields,
});
export type ArticleVocabulary = z.infer<typeof ArticleVocabulary>;

export const ArticleTags = z.object({
  articleId: z.string(),
  tags: z.array(z.object({ id: z.string(), name: z.string(), slug: z.string(), scope: z.string() })),
  ...AiFallbackFields,
});

export const LessonScaffold = z.object({
  hook: z.string(),
  questions: z.array(z.string()),
  keyTerms: z.array(z.object({ term: z.string(), definition: z.string().nullable(), context: z.string().nullable() })),
  ...AiFallbackFields,
});
export type LessonScaffold = z.infer<typeof LessonScaffold>;

// ---- narration --------------------------------------------------------------

export const ArticleSpeech = z.object({
  /** Authenticated narration audio URL; null when narration fell back. */
  audioUrl: z.string().nullable(),
  mimeType: z.string().nullable(),
  plainText: z.string(),
  words: z.array(
    z.object({
      word: z.string(),
      startMs: z.number(),
      endMs: z.number(),
      textStart: z.number().optional(),
      textEnd: z.number().optional(),
    }),
  ),
  voice: z.string(),
  cached: z.boolean(),
  ...AiFallbackFields,
});
export type ArticleSpeech = z.infer<typeof ArticleSpeech>;

export const NarrationText = z.object({ plainText: z.string() });

// ---- offline, levels, reading time, feedback --------------------------------

export const OfflineArticleVersion = z.object({
  id: z.string(),
  version: z.string(),
  contentHash: z.string(),
  updatedAt: IsoDateTime,
});
export const OfflineArticle = z.object({
  id: z.string(),
  title: z.string(),
  sanitizedHtml: z.string(),
  author: z.string().nullable(),
  source: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  heroImage: z.string().nullable(),
  difficulty: z.string().nullable(),
  readingMinutes: z.number().nullable(),
  publishedAt: IsoDateTime.nullable(),
  version: z.string(),
  contentHash: z.string(),
});
export type OfflineArticle = z.infer<typeof OfflineArticle>;

export const ArticleLevels = z.object({ levels: z.array(ReadingLevelKey) });

export const ReadingTimeBody = z.object({ activeMs: z.number().min(0).max(3_600_000) });
export const ReadingTime = z.object({ timeSpentMs: z.number().nullable() });

export const DIFFICULTY_VOTES = ["too_easy", "just_right", "too_hard"] as const;
export const DifficultyVoteBody = z.object({ vote: z.enum(DIFFICULTY_VOTES) });
export const DifficultyVotes = z.object({
  vote: z.enum(DIFFICULTY_VOTES),
  tooEasy: z.number(),
  justRight: z.number(),
  tooHard: z.number(),
  total: z.number(),
});

// ---- classroom context in the reader ----------------------------------------

export const ActivitiesQuery = z.object({
  /** Educators may preview their assignment's activities as a student. */
  preview: z.enum(["0", "1"]).optional(),
});
export const ReaderActivities = z.object({
  mode: z.enum(["none", "student", "preview"]),
  polls: z.array(
    z.object({
      id: z.string(),
      assignmentId: z.string(),
      classroomName: z.string(),
      question: z.string(),
      options: z.array(z.string()),
      myVote: z.number().nullable(),
      distribution: z.array(z.number()).nullable(),
    }),
  ),
  checks: z.array(
    z.object({
      id: z.string(),
      assignmentId: z.string(),
      afterBlock: z.number(),
      levelKey: z.string(),
      question: z.string(),
      options: z.array(z.string()),
      result: z
        .object({
          selectedIndex: z.number(),
          correct: z.boolean(),
          correctIndex: z.number(),
          explanation: z.string().nullable(),
        })
        .nullable(),
    }),
  ),
});
export type ReaderActivities = z.infer<typeof ReaderActivities>;

const AssignmentRef = z.object({ assignmentId: z.string(), classroomName: z.string() });
export const ReaderAnnotations = z.object({
  teaching: z.array(AssignmentRef),
  learning: z.array(AssignmentRef),
  guides: z.array(
    z.object({
      id: z.string(),
      assignmentId: z.string(),
      classroomName: z.string(),
      quote: z.string(),
      startOffset: z.number(),
      endOffset: z.number(),
      prefix: z.string(),
      suffix: z.string(),
      prompt: z.string(),
      levelKey: z.string(),
      canEdit: z.boolean(),
      updatedAt: IsoDateTime,
    }),
  ),
  responses: z.array(
    z.object({
      id: z.string(),
      assignmentId: z.string(),
      annotationId: z.string().nullable(),
      quote: z.string().nullable(),
      startOffset: z.number().nullable(),
      endOffset: z.number().nullable(),
      body: z.string(),
      levelKey: z.string(),
      createdAt: IsoDateTime,
    }),
  ),
});
export type ReaderAnnotations = z.infer<typeof ReaderAnnotations>;

// ---- writing ----------------------------------------------------------------

export const WRITE_STATUSES = ["DRAFT", "SUBMITTED", "NEEDS_REVISION", "GRADED"] as const;
export const RubricScores = z.object({
  organization: z.number().optional(),
  claim: z.number().optional(),
  evidence: z.number().optional(),
  language: z.number().optional(),
});
export const WriteSubmission = z.object({
  id: z.string(),
  assignmentId: z.string().nullable(),
  status: z.enum(WRITE_STATUSES),
  body: z.string(),
  wordCount: z.number(),
  prompt: z.string(),
  rubricScores: RubricScores,
  teacherFeedback: z.string().nullable(),
  revisionCount: z.number(),
  submittedAt: IsoDateTime.nullable(),
  gradedAt: IsoDateTime.nullable(),
  updatedAt: IsoDateTime,
});
export type WriteSubmission = z.infer<typeof WriteSubmission>;

export const WriteQuery = z.object({ assignmentId: z.string().trim().min(1).max(64).optional() });
export const WriteContext = z.object({
  assignments: z.array(z.object({ id: z.string(), classroomName: z.string(), prompt: z.string() })),
  prompt: z.string(),
  submission: WriteSubmission.nullable(),
});
export type WriteContext = z.infer<typeof WriteContext>;
export const WriteBody = z.object({
  assignmentId: z.string().trim().min(1).max(64).nullable().optional(),
  body: z.string().max(20_000),
});
export const WriteSubmissionEnvelope = z.object({ submission: WriteSubmission });
