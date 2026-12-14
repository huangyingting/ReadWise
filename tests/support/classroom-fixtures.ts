/**
 * Contract-shaped classroom fixtures for v1 route tests. v1 routes parse their
 * responses against `@readwise/contracts`, so mocked domain results must carry
 * every field the contract requires; tests override only what they assert on.
 */
const AT = new Date("2026-01-01T00:00:00.000Z");

export function organizationRow(overrides: Record<string, unknown> = {}) {
  return { id: "org-1", name: "Org", slug: "org", createdAt: AT, updatedAt: AT, ...overrides };
}

export function orgMembershipRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "membership-1",
    orgId: "org-1",
    userId: "user-1",
    role: "Teacher",
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

export function classroomRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "c1",
    name: "Class",
    orgId: "org-1",
    teacherId: "teacher-1",
    archivedAt: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

export function assignmentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "asgn1",
    classroomId: "c1",
    articleId: "art1",
    title: null,
    instructions: null,
    points: null,
    dueDate: null,
    publishState: "PUBLISHED",
    publishAt: null,
    writePrompt: null,
    lockedLevelKey: null,
    wholeClass: true,
    everTargeted: false,
    textSetId: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

export function assignmentDetail(overrides: Record<string, unknown> = {}) {
  return {
    id: "asgn1",
    classroomId: "c1",
    classroomName: "Class",
    articleId: "art1",
    articleTitle: "Article",
    title: null,
    points: null,
    dueDate: null,
    publishState: "PUBLISHED",
    publishAt: null,
    instructions: null,
    wholeClass: true,
    targetStudentIds: [],
    completions: [],
    ...overrides,
  };
}

export function completionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "comp1",
    assignmentId: "asgn1",
    studentId: "student-1",
    status: "COMPLETED",
    quizScore: null,
    pointsAwarded: null,
    completionSource: null,
    completedAt: null,
    feedback: null,
    reviewedAt: null,
    reviewedBy: null,
    levelKeyRead: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

export function classroomAnalytics(overrides: Record<string, unknown> = {}) {
  return {
    classroomId: "c1",
    classroomName: "Class",
    studentCount: 0,
    assignmentCount: 0,
    totalExpected: 0,
    totalCompleted: 0,
    completionRate: 0,
    averageQuizScore: null,
    perAssignment: [],
    perStudent: [],
    drilldown: null,
    redacted: false,
    ...overrides,
  };
}

export function textSetSummary(overrides: Record<string, unknown> = {}) {
  return {
    id: "ts1",
    organizationId: "org-1",
    organizationName: "Org",
    title: "Set",
    essentialQuestion: null,
    visibility: "PRIVATE",
    itemCount: 0,
    ownerId: "user-1",
    ownerName: null,
    updatedAt: AT,
    ...overrides,
  };
}

export function textSetDetail(overrides: Record<string, unknown> = {}) {
  return {
    ...textSetSummary(),
    description: null,
    educatorNotes: null,
    items: [],
    canEdit: true,
    ...overrides,
  };
}

export function guidedPromptRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "g1",
    assignmentId: "as1",
    classroomName: "Class",
    quote: "quote",
    startOffset: 0,
    endOffset: 5,
    prefix: "",
    suffix: "",
    prompt: "Prompt",
    levelKey: "original",
    canEdit: true,
    updatedAt: AT,
    ...overrides,
  };
}

export function annotationResponseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "r1",
    assignmentId: "as1",
    annotationId: null,
    quote: null,
    startOffset: null,
    endOffset: null,
    body: "",
    levelKey: "original",
    createdAt: AT,
    ...overrides,
  };
}

export function joinCodeView(overrides: Record<string, unknown> = {}) {
  return {
    displayCode: "ABCD-2345",
    status: "active",
    expiresAt: null,
    maxUses: null,
    useCount: 0,
    ...overrides,
  };
}
