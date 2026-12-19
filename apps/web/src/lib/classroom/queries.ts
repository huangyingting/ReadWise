/**
 * Classroom and roster read queries.
 *
 * All functions here are read-only. Mutation commands live in
 * {@link ./commands}.
 */
import { levelKeysForArticles } from "@/lib/article-levels/variants";
import type { ReadingLevelKey } from "@/lib/article-levels/levels";
import type {
  AssignmentCompletionSource,
  AssignmentPublishState,
  Classroom,
  ClassroomRole,
  Prisma,
} from "@prisma/client";
import { AssignmentStatus } from "@prisma/client";
import { prisma } from "@/lib/database/prisma";
import {
  readableArticleWhere,
  type ArticleAccessContext,
} from "@/lib/article-library/policy";
import { assignmentLiveWhere, assignmentVisibleToStudentWhere, effectiveStudentIds } from "./targeting";

export type ClassroomMemberRow = {
  userId: string;
  role: ClassroomRole;
  name: string | null;
  email: string | null;
  image: string | null;
};

export type ClassroomStudentCandidateRow = {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
};

export type AssignableArticleOptionRow = {
  id: string;
  title: string;
  author: string | null;
  source: string | null;
  difficulty: string | null;
};

export type AssignmentClassroomRow = {
  id: string;
  classroomId: string;
  points: number | null;
};

export type ClassroomAssignmentMetaRow = {
  assignmentId: string;
  articleTitle: string;
  dueDate: Date | null;
  instructions: string | null;
  title: string | null;
  points: number | null;
  publishState: AssignmentPublishState;
  publishAt: Date | null;
  wholeClass: boolean;
  targetStudentIds: string[];
  /** Write Prompt override (#1305); null uses the article default. */
  writePrompt: string | null;
  /** Submitted written responses (drafts excluded). */
  responseCount: number;
  /** Guided prompts and learner replies/evidence (#1307). */
  annotationCount: number;
  annotationResponseCount: number;
  /** Reading level lock (#1303); null lets learners choose. */
  lockedLevelKey: string | null;
  /** Levels the article can be read at; empty for single-level articles. */
  levelOptions: ReadingLevelKey[];
};

const NEWEST_FIRST = { createdAt: "desc" } as const;
const ACTIVE_CLASSROOM_WHERE = { archivedAt: null } as const;
const ARCHIVED_CLASSROOM_WHERE = { archivedAt: { not: null } } as const;
const USER_PROFILE_SELECT = {
  id: true,
  name: true,
  email: true,
  image: true,
} as const;
const STUDENT_PICKER_LIMIT = 25;
const ARTICLE_PICKER_LIMIT = 25;

function classroomMembership(userId: string, role?: ClassroomRole) {
  return role ? { members: { some: { userId, role } } } : { members: { some: { userId } } };
}

export function getClassroom(classroomId: string): Promise<Classroom | null> {
  return prisma.classroom.findUnique({ where: { id: classroomId } });
}

export function getAssignmentClassroom(
  assignmentId: string,
): Promise<AssignmentClassroomRow | null> {
  return prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: { id: true, classroomId: true, points: true },
  });
}

/**
 * Due date + instructions for every assignment in a classroom, keyed by
 * assignment id. The analytics `perAssignment` aggregate omits these editable
 * fields, so the teacher view merges this in for the overdue badge and the edit
 * form prefill.
 */
export async function listClassroomAssignmentMeta(
  classroomId: string,
): Promise<ClassroomAssignmentMetaRow[]> {
  const rows = await prisma.assignment.findMany({
    where: { classroomId },
    select: {
      id: true,
      dueDate: true,
      instructions: true,
      title: true,
      points: true,
      publishState: true,
      publishAt: true,
      wholeClass: true,
      writePrompt: true,
      lockedLevelKey: true,
      articleId: true,
      article: { select: { title: true } },
      targets: { select: { studentId: true } },
      _count: {
        select: {
          writeSubmissions: { where: { status: { not: "DRAFT" } } },
          annotations: true,
          annotationResponses: true,
        },
      },
    },
  });
  const levels = await levelKeysForArticles([...new Set(rows.map((r) => r.articleId))]);
  return rows.map((r) => ({
    assignmentId: r.id,
    articleTitle: r.article.title,
    dueDate: r.dueDate,
    instructions: r.instructions,
    title: r.title,
    points: r.points,
    publishState: r.publishState,
    publishAt: r.publishAt,
    wholeClass: r.wholeClass !== false,
    targetStudentIds: r.targets.map((t) => t.studentId),
    writePrompt: r.writePrompt ?? null,
    responseCount: r._count?.writeSubmissions ?? 0,
    annotationCount: r._count?.annotations ?? 0,
    annotationResponseCount: r._count?.annotationResponses ?? 0,
    lockedLevelKey: r.lockedLevelKey ?? null,
    levelOptions: levels.get(r.articleId) ?? [],
  }));
}

/** Classrooms in an org, newest first. */
export function listClassroomsForOrg(orgId: string): Promise<Classroom[]> {
  return prisma.classroom.findMany({
    where: { orgId, ...ACTIVE_CLASSROOM_WHERE },
    orderBy: NEWEST_FIRST,
  });
}

/**
 * Classrooms a teacher leads — either as the primary `teacherId` or via a
 * Teacher ClassroomMembership. De-duplicated, newest first.
 */
export async function listClassroomsForTeacher(
  teacherId: string,
): Promise<Classroom[]> {
  return prisma.classroom.findMany({
    where: {
      ...ACTIVE_CLASSROOM_WHERE,
      org: {
        memberships: {
          some: {
            userId: teacherId,
            role: { in: ["OrgAdmin", "Teacher"] },
          },
        },
      },
      OR: [
        { teacherId },
        classroomMembership(teacherId, "Teacher"),
      ],
    },
    orderBy: NEWEST_FIRST,
  });
}

/**
 * Archived classrooms a teacher leads — same teacher scoping as
 * listClassroomsForTeacher, but restricted to archived rows for recovery UI.
 */
export function listArchivedClassroomsForTeacher(
  teacherId: string,
): Promise<Classroom[]> {
  return prisma.classroom.findMany({
    where: {
      ...ARCHIVED_CLASSROOM_WHERE,
      org: {
        memberships: {
          some: {
            userId: teacherId,
            role: { in: ["OrgAdmin", "Teacher"] },
          },
        },
      },
      OR: [
        { teacherId },
        classroomMembership(teacherId, "Teacher"),
      ],
    },
    orderBy: NEWEST_FIRST,
  });
}

/** A student's classrooms (any role membership). */
export function listClassroomsForStudent(userId: string): Promise<Classroom[]> {
  return prisma.classroom.findMany({
    where: { ...classroomMembership(userId), ...ACTIVE_CLASSROOM_WHERE },
    orderBy: NEWEST_FIRST,
  });
}

/** Roster of a classroom (teachers first, then students), joined with users. */
export async function listClassroomMembers(
  classroomId: string,
): Promise<ClassroomMemberRow[]> {
  const rows = await prisma.classroomMembership.findMany({
    where: { classroomId },
    include: { user: { select: USER_PROFILE_SELECT } },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
  });
  return rows.map((r) => ({
    userId: r.userId,
    role: r.role,
    name: r.user.name,
    email: r.user.email,
    image: r.user.image,
  }));
}

function buildStudentCandidateWhere(
  classroomId: string,
  orgId: string,
  query: string,
): Prisma.UserWhereInput {
  return {
    memberships: { some: { orgId } },
    classroomMemberships: { none: { classroomId } },
    ...(query
      ? {
          OR: [
            { name: { contains: query } },
            { email: { contains: query } },
          ],
        }
      : {}),
  };
}

export function searchClassroomStudentCandidates(
  classroomId: string,
  orgId: string,
  query = "",
  limit = STUDENT_PICKER_LIMIT,
): Promise<ClassroomStudentCandidateRow[]> {
  const trimmedQuery = query.trim();
  return prisma.user.findMany({
    where: buildStudentCandidateWhere(classroomId, orgId, trimmedQuery),
    select: USER_PROFILE_SELECT,
    orderBy: [{ name: "asc" }, { email: "asc" }],
    take: Math.max(1, Math.min(limit, STUDENT_PICKER_LIMIT)),
  });
}

/**
 * Count of pending (not-yet-completed) assignments for a student across all
 * their enrolled, non-archived classrooms. An assignment is pending when the
 * student has no COMPLETED completion row — covers both the ASSIGNED default
 * and any IN_PROGRESS row. Mirrors the visibility filter used by
 * {@link listAssignmentsForStudent} in student-reads.ts.
 *
 * Server-only (uses prisma directly). Intended for the RSC layout badge only.
 */
export function countPendingAssignmentsForStudent(studentId: string): Promise<number> {
  const now = new Date();
  return prisma.assignment.count({
    where: {
      classroom: { archivedAt: null, members: { some: { userId: studentId } } },
      AND: [assignmentVisibleToStudentWhere(studentId), assignmentLiveWhere(now)],
      NOT: { completions: { some: { studentId, status: AssignmentStatus.COMPLETED } } },
    },
  });
}

export type TeacherAssignmentRow = {
  assignmentId: string;
  classroomId: string;
  classroomName: string;
  articleId: string;
  articleTitle: string;
  title: string | null;
  points: number | null;
  dueDate: Date | null;
  publishState: AssignmentPublishState;
  publishAt: Date | null;
  completedCount: number;
  studentCount: number;
  targetCount: number;
};

/**
 * Every assignment across the classrooms a teacher leads (owner or Teacher
 * member), non-archived only. Includes per-assignment completed vs. enrolled
 * student counts. Sorted soonest-due first (undated last) so overdue work
 * surfaces at the top — mirrors the due-date sort used by student-reads.
 */
export async function listAssignmentsForTeacher(
  teacherId: string,
): Promise<TeacherAssignmentRow[]> {
  const rows = await prisma.assignment.findMany({
    where: {
      classroom: {
        ...ACTIVE_CLASSROOM_WHERE,
        org: {
          memberships: {
            some: {
              userId: teacherId,
              role: { in: ["OrgAdmin", "Teacher"] },
            },
          },
        },
        OR: [{ teacherId }, classroomMembership(teacherId, "Teacher")],
      },
    },
    select: {
      id: true,
      dueDate: true,
      title: true,
      points: true,
      publishState: true,
      publishAt: true,
      wholeClass: true,
      classroom: {
        select: {
          id: true,
          name: true,
          members: { where: { role: "Student" }, select: { userId: true } },
        },
      },
      article: { select: { id: true, title: true } },
      completions: { where: { status: AssignmentStatus.COMPLETED }, select: { studentId: true } },
      targets: { select: { studentId: true } },
    },
  });
  return rows
    .map((r) => {
      const audience = new Set(
        effectiveStudentIds(
          r.classroom.members.map((m) => m.userId),
          r.wholeClass !== false ? null : r.targets.map((t) => t.studentId),
        ),
      );
      return {
        assignmentId: r.id,
        classroomId: r.classroom.id,
        classroomName: r.classroom.name,
        articleId: r.article.id,
        articleTitle: r.article.title,
        title: r.title,
        points: r.points,
        dueDate: r.dueDate,
        publishState: r.publishState,
        publishAt: r.publishAt,
        targetCount: r.targets.length,
        completedCount: r.wholeClass !== false
          ? r.completions.length
          : r.completions.filter((c) => audience.has(c.studentId)).length,
        studentCount: audience.size,
      };
    })
    .sort((a, b) => (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity));
}

export type AssignmentDetailCompletion = {
  studentId: string;
  name: string | null;
  email: string | null;
  status: AssignmentStatus;
  quizScore: number | null;
  pointsAwarded: number | null;
  completionSource: AssignmentCompletionSource | null;
  completedAt: Date | null;
  feedback: string | null;
  reviewedAt: Date | null;
};
export type AssignmentDetail = {
  id: string;
  classroomId: string;
  classroomName: string;
  articleId: string;
  articleTitle: string;
  title: string | null;
  points: number | null;
  dueDate: Date | null;
  publishState: AssignmentPublishState;
  publishAt: Date | null;
  instructions: string | null;
  wholeClass: boolean;
  targetStudentIds: string[];
  completions: AssignmentDetailCompletion[];
};

/** One assignment plus optional per-student completions for authorized drilldown viewers. */
export async function getAssignmentDetail(
  assignmentId: string,
  options: { includeIndividualData?: boolean } = {},
): Promise<AssignmentDetail | null> {
  const row = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: {
      id: true,
      classroomId: true,
      dueDate: true,
      instructions: true,
      title: true,
      points: true,
      publishState: true,
      publishAt: true,
      wholeClass: true,
      classroom: { select: { name: true } },
      article: { select: { id: true, title: true } },
      targets: { select: { studentId: true } },
      completions: {
        select: {
          studentId: true,
          status: true,
          quizScore: true,
          pointsAwarded: true,
          completionSource: true,
          completedAt: true,
          feedback: true,
          reviewedAt: true,
          student: { select: { name: true, email: true } },
        },
      },
    },
  });
  if (!row) return null;
  const targetIds = new Set(row.targets.map((t) => t.studentId));
  const audienceCompletions = row.wholeClass !== false
    ? row.completions
    : row.completions.filter((c) => targetIds.has(c.studentId));
  const keptCompletions = options.includeIndividualData === false
    ? []
    : audienceCompletions;
  return {
    id: row.id,
    classroomId: row.classroomId,
    classroomName: row.classroom.name,
    articleId: row.article.id,
    articleTitle: row.article.title,
    title: row.title,
    points: row.points,
    dueDate: row.dueDate,
    publishState: row.publishState,
    publishAt: row.publishAt,
    instructions: row.instructions,
    wholeClass: row.wholeClass !== false,
    targetStudentIds: row.targets.map((t) => t.studentId),
    completions: keptCompletions.map((c) => ({
      studentId: c.studentId,
      name: c.student.name,
      email: c.student.email,
      status: c.status,
      quizScore: c.quizScore,
      pointsAwarded: c.pointsAwarded,
      completionSource: c.completionSource,
      completedAt: c.completedAt,
      feedback: c.feedback,
      reviewedAt: c.reviewedAt,
    })),
  };
}

export function searchAssignableArticleOptions(
  context: ArticleAccessContext,
  query = "",
  limit = ARTICLE_PICKER_LIMIT,
): Promise<AssignableArticleOptionRow[]> {
  const trimmedQuery = query.trim();
  return prisma.article.findMany({
    where: readableArticleWhere(context, {
      ...(trimmedQuery
        ? {
            OR: [
              { title: { contains: trimmedQuery } },
              { author: { contains: trimmedQuery } },
              { source: { contains: trimmedQuery } },
            ],
          }
        : {}),
    }),
    select: {
      id: true,
      title: true,
      author: true,
      source: true,
      difficulty: true,
    },
    orderBy: [{ title: "asc" }],
    take: Math.max(1, Math.min(limit, ARTICLE_PICKER_LIMIT)),
  });
}
