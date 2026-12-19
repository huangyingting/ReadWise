/**
 * Organizations, classrooms, assignments, reading activities, guided
 * annotations, writing review, and text sets (teacher and learner sides).
 */
import { z } from "zod";
import { IsoDateTime, ReadingLevelKey } from "./common.ts";
import { WriteSubmission } from "./reader.ts";

const Id = z.string().trim().min(1).max(200);
const Person = z.object({ id: z.string(), name: z.string().nullable(), email: z.string().nullable() });

// ---- organizations ----------------------------------------------------------

export const MEMBERSHIP_ROLES = ["OrgAdmin", "Teacher", "Member", "Student"] as const;
export const MembershipRole = z.enum(MEMBERSHIP_ROLES);

export const Organization = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export const OrgMembership = z.object({
  id: z.string(),
  orgId: z.string(),
  userId: z.string(),
  role: MembershipRole,
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export const OrgMemberships = z.object({ memberships: z.array(OrgMembership.extend({ org: Organization })) });
export const CreateOrgBody = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z.string().trim().min(1).max(120).nullish(),
});
export const CreatedOrg = z.object({ organization: Organization, membership: OrgMembership });
export const OrganizationEnvelope = z.object({ organization: Organization });
export const OrgMembers = z.object({
  members: z.array(OrgMembership.extend({ user: Person.extend({ image: z.string().nullable() }) })),
});
export const OrgMemberBody = z.object({ userId: Id, role: MembershipRole });
export const OrgMembershipChanged = z.object({ ok: z.literal(true), membership: OrgMembership });
export const OrgMemberParams = z.object({ id: Id, memberId: Id });
export const OrgRoleBody = z.object({ role: MembershipRole });
export const OrgRoleChanged = z.object({ ok: z.literal(true), role: MembershipRole });

// ---- classrooms -------------------------------------------------------------

export const Classroom = z.object({
  id: z.string(),
  name: z.string(),
  orgId: z.string(),
  teacherId: z.string(),
  archivedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type Classroom = z.infer<typeof Classroom>;
export const ClassroomsQuery = z.object({ archived: z.enum(["true", "false"]).optional() });
export const ClassroomList = z.object({ classrooms: z.array(Classroom) });
export const CreateClassroomBody = z.object({ orgId: Id, name: z.string().trim().min(1).max(120) });
export const ClassroomEnvelope = z.object({ classroom: Classroom });
export const UpdateClassroomBody = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  archived: z.boolean().optional(),
});
export const UpdatedClassroom = z.object({ ok: z.literal(true), classroom: Classroom });

export const CLASSROOM_ROLES = ["Teacher", "Student"] as const;
export const ClassroomMemberBody = z.object({ userId: Id, role: z.enum(CLASSROOM_ROLES).nullish() });
export const ClassroomMemberAdded = z.object({
  ok: z.literal(true),
  member: z.object({
    id: z.string(),
    classroomId: z.string(),
    userId: z.string(),
    role: z.enum(CLASSROOM_ROLES),
    createdAt: IsoDateTime,
  }),
});
export const ClassroomMemberParams = z.object({ id: Id, userId: Id });

export const SearchTermQuery = z.object({ q: z.string().max(100).default("") });
export const StudentCandidates = z.object({
  candidates: z.array(Person.extend({ image: z.string().nullable() })),
});
export const ClassroomArticleOptions = z.object({
  articles: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      author: z.string().nullable(),
      source: z.string().nullable(),
      difficulty: z.string().nullable(),
    }),
  ),
});

export const JoinCode = z.object({
  /** Formatted for display, e.g. `ABCD-2345`. */
  displayCode: z.string(),
  status: z.enum(["active", "disabled", "expired", "exhausted"]),
  expiresAt: IsoDateTime.nullable(),
  maxUses: z.number().nullable(),
  useCount: z.number(),
});
export const JoinCodeEnvelope = z.object({ joinCode: JoinCode.nullable() });
export const RotateJoinCodeBody = z.object({
  expiresInDays: z.number().int().min(1).max(365).nullish(),
  maxUses: z.number().int().min(1).max(1000).nullish(),
});
export const RotatedJoinCode = z.object({ ok: z.literal(true), joinCode: JoinCode });
export const DisabledJoinCode = z.object({ ok: z.literal(true), joinCode: JoinCode.nullable() });
export const JoinClassroomBody = z.object({ code: z.string().trim().min(1).max(16) });
export const JoinedClassroom = z.object({
  ok: z.literal(true),
  alreadyMember: z.boolean(),
  classroom: z.object({ id: z.string(), name: z.string() }),
});

// ---- classroom analytics ----------------------------------------------------

export const ASSIGNMENT_STATUSES = ["ASSIGNED", "IN_PROGRESS", "COMPLETED"] as const;
export const AssignmentStatus = z.enum(ASSIGNMENT_STATUSES);
export const CompletionSource = z.enum(["SELF", "READING", "QUIZ"]);
export const ViewerRole = z.enum(["learner", "teacher", "orgAdmin", "systemAdmin"]);

export const AnalyticsFilters = z.object({
  assignmentId: z.string().trim().max(200).optional(),
  studentId: z.string().trim().max(200).optional(),
});
export const ClassroomAnalytics = z.object({
  classroomId: z.string(),
  classroomName: z.string(),
  studentCount: z.number(),
  assignmentCount: z.number(),
  totalExpected: z.number(),
  totalCompleted: z.number(),
  completionRate: z.number(),
  averageQuizScore: z.number().nullable(),
  perAssignment: z.array(
    z.object({
      assignmentId: z.string(),
      articleTitle: z.string(),
      assigned: z.number(),
      completed: z.number(),
      inProgress: z.number(),
      notStarted: z.number(),
      completionRate: z.number(),
      averageQuizScore: z.number().nullable(),
    }),
  ),
  /** Empty for aggregate-only viewers (org admins). */
  perStudent: z.array(
    z.object({
      studentId: z.string(),
      name: z.string().nullable(),
      email: z.string().nullable(),
      completed: z.number(),
      total: z.number(),
      completionRate: z.number(),
      averageQuizScore: z.number().nullable(),
    }),
  ),
  drilldown: z
    .object({
      filters: AnalyticsFilters,
      rows: z.array(
        z.object({
          assignmentId: z.string(),
          articleTitle: z.string(),
          studentId: z.string(),
          name: z.string().nullable(),
          email: z.string().nullable(),
          status: AssignmentStatus,
          quizScore: z.number().nullable(),
          pointsAwarded: z.number().nullable(),
          completionSource: CompletionSource.nullable(),
          dueDate: IsoDateTime.nullable(),
          completedAt: IsoDateTime.nullable(),
          feedback: z.string().nullable(),
        }),
      ),
    })
    .nullable(),
  /** True when individual rows were withheld for this viewer. */
  redacted: z.boolean(),
});
export type ClassroomAnalytics = z.infer<typeof ClassroomAnalytics>;
export const ClassroomAnalyticsReport = z.object({ role: ViewerRole, analytics: ClassroomAnalytics });
export const ClassroomAnalyticsExportQuery = AnalyticsFilters.extend({ format: z.enum(["csv", "json"]).default("json") });

const SkillCell = z.object({ correct: z.number(), total: z.number() });
const SkillCells = z.record(z.string(), SkillCell);
export const ClassroomSkills = z.object({
  role: ViewerRole,
  matrix: z.object({
    skills: z.array(z.string()),
    classTotals: SkillCells,
    /** Null for aggregate-only viewers. */
    students: z
      .array(z.object({ studentId: z.string(), name: z.string().nullable(), email: z.string().nullable(), cells: SkillCells }))
      .nullable(),
    attemptCount: z.number(),
  }),
});
export type ClassroomSkills = z.infer<typeof ClassroomSkills>;
export const FormatQuery = z.object({ format: z.enum(["csv", "json"]).default("json") });

// ---- assignments ------------------------------------------------------------

export const PUBLISH_STATES = ["DRAFT", "SCHEDULED", "PUBLISHED"] as const;
export const PublishState = z.enum(PUBLISH_STATES);

export const Assignment = z.object({
  id: z.string(),
  classroomId: z.string(),
  articleId: z.string(),
  title: z.string().nullable(),
  instructions: z.string().nullable(),
  points: z.number().nullable(),
  dueDate: IsoDateTime.nullable(),
  publishState: PublishState,
  publishAt: IsoDateTime.nullable(),
  writePrompt: z.string().nullable(),
  lockedLevelKey: z.string().nullable(),
  wholeClass: z.boolean(),
  everTargeted: z.boolean(),
  textSetId: z.string().nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type Assignment = z.infer<typeof Assignment>;
export const AssignmentEnvelope = z.object({ assignment: Assignment });

const AssignmentFields = {
  dueDate: z.string().trim().min(1).max(40).nullish(),
  instructions: z.string().trim().max(2000).nullish(),
  points: z.number().int().min(0).max(10_000).nullish(),
  studentIds: z.array(Id).max(200).nullish(),
  publishState: PublishState.nullish(),
  publishAt: z.string().trim().max(40).nullish(),
};
export const CreateAssignmentBody = z.object({
  articleId: Id,
  title: z.string().trim().max(200).nullish(),
  /** Lock the reading level; null lets learners choose (#1303). */
  lockedLevelKey: ReadingLevelKey.nullish(),
  ...AssignmentFields,
});
export const BulkAssignmentBody = z.object({ articleIds: z.array(Id).max(50), ...AssignmentFields });
export const BulkAssignmentResult = z.object({
  created: z.array(Assignment),
  failed: z.array(z.object({ articleId: z.string(), reason: z.string() })),
});
export const UpdateAssignmentBody = z.object({
  title: z.string().trim().max(200).optional(),
  writePrompt: z.string().trim().max(1000).optional(),
  lockedLevelKey: ReadingLevelKey.nullable().optional(),
  dueDate: z.string().trim().max(40).optional(),
  instructions: z.string().trim().max(2000).optional(),
  points: z.number().int().min(0).max(10_000).nullable().optional(),
  studentIds: z.array(Id).max(200).optional(),
  publishState: PublishState.optional(),
  publishAt: z.string().trim().max(40).optional(),
});

export const AssignmentDetail = z.object({
  assignment: z.object({
    id: z.string(),
    classroomId: z.string(),
    classroomName: z.string(),
    articleId: z.string(),
    articleTitle: z.string(),
    title: z.string().nullable(),
    points: z.number().nullable(),
    dueDate: IsoDateTime.nullable(),
    publishState: PublishState,
    publishAt: IsoDateTime.nullable(),
    instructions: z.string().nullable(),
    wholeClass: z.boolean(),
    targetStudentIds: z.array(z.string()),
    /** Empty for aggregate-only viewers. */
    completions: z.array(
      z.object({
        studentId: z.string(),
        name: z.string().nullable(),
        email: z.string().nullable(),
        status: AssignmentStatus,
        quizScore: z.number().nullable(),
        pointsAwarded: z.number().nullable(),
        completionSource: CompletionSource.nullable(),
        completedAt: IsoDateTime.nullable(),
        feedback: z.string().nullable(),
        reviewedAt: IsoDateTime.nullable(),
      }),
    ),
  }),
});
export type AssignmentDetail = z.infer<typeof AssignmentDetail>;

export const AssignmentCompletion = z.object({
  id: z.string(),
  assignmentId: z.string(),
  studentId: z.string(),
  status: AssignmentStatus,
  quizScore: z.number().nullable(),
  pointsAwarded: z.number().nullable(),
  completionSource: CompletionSource.nullable(),
  completedAt: IsoDateTime.nullable(),
  feedback: z.string().nullable(),
  reviewedAt: IsoDateTime.nullable(),
  reviewedBy: z.string().nullable(),
  levelKeyRead: z.string().nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
/** A learner reporting their own progress; quiz scores clamp to 0–100. */
export const CompletionBody = z.object({
  status: AssignmentStatus.nullish(),
  quizScore: z
    .number()
    .transform((value) => Math.min(100, Math.max(0, Math.round(value))))
    .nullish(),
});
export const RecordedCompletion = z.object({ ok: z.literal(true), completion: AssignmentCompletion });
export const CompletionParams = z.object({ id: Id, studentId: Id });
export const ReviewCompletionBody = z.object({
  feedback: z.string().trim().max(2000).nullish(),
  /** Null clears the score; omitted leaves it unchanged. */
  pointsAwarded: z.number().int().min(0).max(100_000).nullable().optional(),
});
export const ReviewedCompletion = z.object({ completion: AssignmentCompletion });
export const RemindResult = z.object({
  result: z.object({ total: z.number(), notified: z.number(), skipped: z.number(), suppressed: z.number() }),
});
export const ReopenResult = z.object({ result: z.object({ reopened: z.number() }) });

/** One of the caller's assigned readings, with only their own completion. */
export const StudentAssignment = z.object({
  assignmentId: z.string(),
  classroomId: z.string(),
  classroomName: z.string(),
  articleId: z.string(),
  articleTitle: z.string(),
  title: z.string().nullable(),
  points: z.number().nullable(),
  pointsAwarded: z.number().nullable(),
  dueDate: IsoDateTime.nullable(),
  instructions: z.string().nullable(),
  feedback: z.string().nullable(),
  status: AssignmentStatus,
  quizScore: z.number().nullable(),
  completedAt: IsoDateTime.nullable(),
  textSet: z.object({ id: z.string(), title: z.string(), essentialQuestion: z.string().nullable() }).nullable(),
  assignedAt: IsoDateTime,
});
export type StudentAssignment = z.infer<typeof StudentAssignment>;
export const StudentAssignments = z.object({ assignments: z.array(StudentAssignment) });

// ---- reading activities -----------------------------------------------------

export const PollBody = z.object({
  question: z.string().trim().min(1).max(500),
  options: z.array(z.string().trim().max(200)).max(5),
});
export const SavedPoll = z.object({ pollId: z.string() });
export const CheckBody = z.object({
  afterBlock: z.number().int().min(0).max(10_000),
  question: z.string().trim().min(1).max(500),
  options: z.array(z.string().trim().max(200)).max(4),
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string().trim().max(600).nullish(),
  levelKey: ReadingLevelKey.nullish(),
});
export const SavedCheck = z.object({ checkId: z.string() });
export const VoteBody = z.object({ optionIndex: z.number().int().min(0).max(20) });
export const VoteResult = z.object({ myVote: z.number(), distribution: z.array(z.number()) });
export const CheckAnswerBody = z.object({ selectedIndex: z.number().int().min(0).max(20) });
export const CheckAnswerResult = z.object({
  result: z.object({
    selectedIndex: z.number(),
    correct: z.boolean(),
    correctIndex: z.number(),
    explanation: z.string().nullable(),
  }),
});
export const AssignmentActivities = z.object({
  assignment: z.object({ id: z.string(), classroomName: z.string(), articleId: z.string() }),
  poll: z
    .object({
      id: z.string(),
      assignmentId: z.string(),
      question: z.string(),
      options: z.array(z.string()),
      distribution: z.array(z.number()),
      voters: z.number(),
    })
    .nullable(),
  checks: z.array(
    z.object({
      id: z.string(),
      afterBlock: z.number(),
      levelKey: z.string(),
      question: z.string(),
      options: z.array(z.string()),
      correctIndex: z.number(),
      explanation: z.string().nullable(),
      answered: z.number(),
      correctCount: z.number(),
    }),
  ),
});
export type AssignmentActivities = z.infer<typeof AssignmentActivities>;

// ---- guided annotations -----------------------------------------------------

const AnchorFields = {
  quote: z.string().min(1).max(2000),
  startOffset: z.number().int().min(0).max(10_000_000),
  endOffset: z.number().int().min(1).max(10_000_000),
  prefix: z.string().max(256).nullish(),
  suffix: z.string().max(256).nullish(),
  /** Reading level whose text the offsets index (#1303). */
  levelKey: ReadingLevelKey.nullish(),
};
export const CreateGuideBody = z.object({ ...AnchorFields, prompt: z.string().trim().min(1).max(1000) });
export const UpdateGuideBody = z.object({ prompt: z.string().trim().min(1).max(1000) });
export const GuidedPrompt = z.object({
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
});
export const GuideEnvelope = z.object({ guide: GuidedPrompt });

export const AnnotationResponseBody = z.object({
  /** The guided prompt being answered; null for free evidence. */
  annotationId: z.string().trim().min(1).max(64).nullish(),
  anchor: z.object(AnchorFields).nullish(),
  body: z.string().trim().max(2000),
});
export const AnnotationResponse = z.object({
  id: z.string(),
  assignmentId: z.string(),
  annotationId: z.string().nullable(),
  quote: z.string().nullable(),
  startOffset: z.number().nullable(),
  endOffset: z.number().nullable(),
  body: z.string(),
  levelKey: z.string(),
  createdAt: IsoDateTime,
});
export const AnnotationResponseEnvelope = z.object({ response: AnnotationResponse });
const StudentResponse = AnnotationResponse.extend({ student: Person });
export const AnnotationReview = z.object({
  assignment: z.object({
    id: z.string(),
    classroomId: z.string(),
    classroomName: z.string(),
    articleId: z.string(),
    articleTitle: z.string(),
  }),
  guides: z.array(
    z.object({
      id: z.string(),
      assignmentId: z.string(),
      quote: z.string(),
      startOffset: z.number(),
      endOffset: z.number(),
      prefix: z.string(),
      suffix: z.string(),
      prompt: z.string(),
      levelKey: z.string(),
      updatedAt: IsoDateTime,
      responses: z.array(StudentResponse),
    }),
  ),
  evidence: z.array(StudentResponse),
});
export type AnnotationReview = z.infer<typeof AnnotationReview>;

// ---- writing review ---------------------------------------------------------

export const AssignmentSubmissions = z.object({
  assignment: z.object({
    id: z.string(),
    classroomId: z.string(),
    classroomName: z.string(),
    articleId: z.string(),
    articleTitle: z.string(),
    prompt: z.string(),
  }),
  submissions: z.array(WriteSubmission.extend({ student: Person })),
});
export type AssignmentSubmissions = z.infer<typeof AssignmentSubmissions>;
export const ReviewWriteBody = z.object({
  action: z.enum(["grade", "return"]),
  /** Unknown criteria are dropped and scores clamped by the server. */
  rubricScores: z.record(z.string(), z.unknown()),
  feedback: z.string().trim().max(4000).nullish(),
});
export const ReviewedSubmission = z.object({ submission: WriteSubmission });

// ---- text sets --------------------------------------------------------------

export const TEXT_SET_VISIBILITIES = ["PRIVATE", "ORG"] as const;
export const TextSetSummary = z.object({
  id: z.string(),
  organizationId: z.string(),
  organizationName: z.string(),
  title: z.string(),
  essentialQuestion: z.string().nullable(),
  visibility: z.enum(TEXT_SET_VISIBILITIES),
  itemCount: z.number(),
  ownerId: z.string().nullable(),
  ownerName: z.string().nullable(),
  updatedAt: IsoDateTime,
});
export const TextSetList = z.object({ mine: z.array(TextSetSummary), shared: z.array(TextSetSummary) });
export const TextSetDetail = z.object({
  textSet: TextSetSummary.extend({
    description: z.string().nullable(),
    educatorNotes: z.string().nullable(),
    items: z.array(
      z.object({
        articleId: z.string(),
        title: z.string(),
        source: z.string().nullable(),
        difficulty: z.string().nullable(),
        guidingNote: z.string().nullable(),
      }),
    ),
    canEdit: z.boolean(),
  }),
});
export type TextSetDetail = z.infer<typeof TextSetDetail>;
const TextSetFields = {
  title: z.string().trim().min(1).max(200),
  essentialQuestion: z.string().trim().max(500).nullable(),
  description: z.string().trim().max(2000).nullable(),
  educatorNotes: z.string().trim().max(4000).nullable(),
  visibility: z.enum(TEXT_SET_VISIBILITIES),
  items: z
    .array(z.object({ articleId: z.string().trim().min(1).max(64), guidingNote: z.string().trim().max(1000).nullable() }))
    .max(20),
};
export const CreateTextSetBody = z.object({ organizationId: z.string().trim().min(1).max(64), ...TextSetFields });
export const UpdateTextSetBody = z.object(TextSetFields);
export const TextSetCreated = z.object({ ok: z.literal(true), id: z.string() });
export const AssignTextSetBody = z.object({
  classroomIds: z.array(z.string().trim().min(1).max(64)).max(20),
  dueDate: z.string().trim().max(40).nullish(),
});
export const TextSetAssigned = z.object({
  ok: z.literal(true),
  classrooms: z.array(z.object({ classroomId: z.string(), created: z.number(), failed: z.number() })),
});
export const TextSetArticleQuery = z.object({
  organizationId: z.string().trim().min(1).max(64),
  q: z.string().max(100).default(""),
});
export const TextSetArticleOptions = z.object({
  articles: z.array(
    z.object({ id: z.string(), title: z.string(), source: z.string().nullable(), difficulty: z.string().nullable() }),
  ),
});
