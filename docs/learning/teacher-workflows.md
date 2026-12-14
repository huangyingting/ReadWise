---
type: "design"
status: "current"
last_updated: "2026-12-14"
description: "Teacher and student assignment workflows on Access-owned organizations, classrooms, memberships, and assignments: classroom and roster management, assigning readable articles, completion tracking, and classroom analytics boundaries."
---

# Teacher workflows and assignments

Teacher workflows are the learner-facing education layer on top of the Access
subsystem's multi-tenant organization and classroom model. Access owns roles and
authorization; Learning owns the study/assignment experience and completion
signals.

## Teacher workflow

```mermaid
flowchart TD
    n0["Create classroom"] --> n1["Manage membership"]
    n1["Manage membership"] --> n2["Create assignment"]
    n2["Create assignment"] --> n3["Student reads and submits"]
    n3["Student reads and submits"] --> n4["Record completion"]
    n4["Record completion"] --> n5["View scoped analytics"]
```
## Code map

| Area | Code | Purpose |
| --- | --- | --- |
| Teacher landing | `apps/web/src/app/(app)/teacher/page.tsx` | Teacher classroom overview. |
| Classroom detail | `apps/web/src/app/(app)/teacher/classrooms/[id]/page.tsx` | Roster, assignments, analytics, and classroom actions. |
| Student assignments | `apps/web/src/app/(app)/assignments/page.tsx` | Authenticated learner view of assigned readings. |
| Join a class | `apps/web/src/app/(app)/join-class/page.tsx`, Settings → Classes | Learner class-code entry. |
| Classroom APIs | `/api/v1/classrooms`, `/api/v1/classrooms/[id]/members`, `/api/v1/classrooms/[id]/join-code`, `/api/v1/classrooms/join`, `/api/v1/classrooms/[id]/assignments`, `/api/v1/classrooms/[id]/analytics` | Create/manage classrooms, roster, assignments, analytics. |
| Assignment API | `/api/v1/assignments/[id]/completion` | Student completion/quiz-score status update. |
| Access model | `Organization`, `Membership`, `Classroom`, `ClassroomMembership`, `Assignment`, `AssignmentCompletion` | Tenant/classroom data model in Prisma. |
| RBAC | `apps/web/src/lib/access/rbac.ts`, `docs/access/rbac.md` | Tenant/classroom capability resolution. |
| Tests | `apps/web/tests/classroom*.test.ts`, `apps/web/tests/assignment*.test.ts`, `apps/web/e2e/teacher-classroom.spec.ts` | Authorization, route, query, progress, and e2e coverage. |

## Role boundary

- `OrgAdmin` and `Teacher` are tenant roles, not global `Admin` roles.
- Teachers manage their classrooms and assignments within their organization.
- Students see only their own assignment state.
- Global admin-only article/tag/member operations remain separate and must not be
  exposed through teacher workflows.

## Classroom lifecycle

A teacher can create a classroom in an organization where they have the required
membership/capability. A classroom has:

- `orgId`;
- `name`;
- `teacherId`;
- roster entries in `ClassroomMembership`.

Roster changes are scoped to the classroom. Adding a student should not grant
system admin privileges or visibility into unrelated classrooms.

### Write prompts

Each assignment can carry its own Write Prompt (in the assignment's Edit
form); otherwise the article's default applies. Students answer in the
reader's Write tab, and the classroom page links to **Written responses (n)**
per assignment, where teachers score a four-part rubric and either grade the
response or return it for revision. Students' independent writing is never
shown to teachers. See [write prompts](write-prompts.md).

### Educator tools in the reader

Opening an article as a teacher shows **Educator tools**: "Apply to your
lesson" (lesson ideas, a printable oral fluency passage, and the assignment's
pre-reading poll and Checks for Understanding), "View as student", and
"Assign to a class". See [educator tools](educator-tools.md).

### Reading levels

For articles with adapted reading levels, the assign and edit forms offer a
**Reading level** lock: leave it on "Student choice" or lock a level so every
student reads and is quizzed at it. See [reading levels](../reader/reading-levels.md).

### Guided prompts and evidence

Teachers reading an assigned article can turn one of their highlights into a
numbered **class prompt** from the reader's Notes tab. Students in the
assignment see the prompt on its passage, reply, and can share their own
highlights as evidence; the classroom page links to **Prompts & evidence (n)**
per assignment. Personal highlights stay private unless a student shares
them. See [classroom annotations](classroom-annotations.md).

### Text sets

Teachers can group readings into **Text Sets** at `/teacher/text-sets` — an
essential question, student instructions, teacher notes, and ordered readings
with guiding notes — keep them private or share them with their
organization's teachers, duplicate colleagues' sets, and assign a whole set to
classrooms as a unit. The classroom page shows unit progress and students see
the readings grouped under the essential question. See
[text sets](text-sets.md).

### Reading skills and answer-key previews

The classroom page's **Reading skills** card shows each student's percent
correct per reading skill (latest quiz attempt per assigned article) with a
class row and CSV export; org admins see the class row only. When assigning,
each selected article has a "Preview answer key & skills" link to its printable
answer key, which lists every question's skill alignment and rationale. See
[reading skills](reading-skills.md).

### Join codes

Instead of adding students one by one, a teacher or org admin can issue a join
code from the classroom page's Join code card: choose an expiry (1, 7, or 30
days, or none) and an optional seat limit (up to 1000), then share the code or the copyable
`/join-class?code=…` link. Rotating replaces the code and invalidates the old
one immediately; Disable stops new joins while existing students stay enrolled.
Archived classrooms can disable a code but not issue one.

Signed-in learners enter the code at `/join-class` (linked from `/assignments`)
or Settings → Classes and are enrolled as `Student`. A rejected code shows why
on the field — not valid, expired, class full, or class no longer active — and
the teacher's card shows how many have joined. The rules, rate limits, and
audit/security events are documented in
[Access: classroom join codes](../access/multi-tenancy.md#classroom-join-codes-1309).

## Assignment lifecycle

Assignments link a classroom to an article with an optional title, due date,
points, instructions, write prompt, and reading-level lock. Current lifecycle:

1. Teacher selects one or more accessible articles and creates assignments
   (`POST /api/v1/classrooms/{id}/assignments`, or `…/assignments/bulk` for
   several articles at once), for the whole class or targeted students.
2. **Publishing:** `PUBLISHED` assignments are live immediately, `SCHEDULED`
   ones become live at `publishAt`, and `DRAFT` ones stay hidden.
   `assignmentLiveWhere` (`apps/web/src/lib/classroom/targeting.ts`) is the
   single "live" predicate for students, reminders, and analytics.
3. Students in the audience see live assignments in `/assignments` (soonest
   due first).
4. Student reading/progress/quiz activity can update `AssignmentCompletion`;
   students can also mark an assignment complete themselves.
5. Teachers can edit (`PATCH /api/v1/assignments/{id}`) or delete an
   assignment, **Re-open** it (`POST /api/v1/assignments/{id}/reopen`) so
   students who completed it must do it again, and **Remind**
   (`POST /api/v1/assignments/{id}/remind`) the students who have not
   finished. Reminders are push notifications through
   `apps/web/src/lib/push/assignment-reminders.ts`; students without
   notifications are skipped.
6. Teacher analytics read aggregate and per-student status for that classroom.
   Teachers can filter by assignment/student, inspect drilldown rows, and export
   the privacy-scoped view as CSV or JSON.

After the route authorizes classroom management, it calls
`createArticleAssignment` in
`apps/web/src/lib/classroom/article-assignments.ts`. That workflow asks Article Library
to validate organization assignability before parsing the optional due date,
normalizes blank instructions to `null`, and creates the row. This preserves
Article Library's controlled `404`/`409` integrity outcomes ahead of due-date
validation; the route only maps the result to HTTP.

`AssignmentStatus` values are controlled by the Prisma enum:

```text
assigned, in_progress, completed
```

Completion rows are unique per `(assignmentId, studentId)`.

## Article access and IDOR safety

Assignment creation and student display must use Article Library access helpers,
not hand-rolled visibility checks. A teacher assigning an article does not make
private or unpublished article content globally visible. Student routes must
verify the authenticated user is the assigned student or an authorized teacher
for the classroom.

## Analytics

Classroom analytics are tenant-scoped education reports, not product analytics
events. They may show per-learner assignment/completion/quiz status to authorized
teachers. They must not leak:

- article text;
- selected text/highlight notes;
- prompts or AI responses;
- private user data outside the classroom.

Aggregate teacher/admin visibility rules are documented in
`analytics/tenant-reporting-privacy.md`.

`GET /api/v1/classrooms/[id]/analytics` accepts optional `assignmentId` and
`studentId` filters. `GET /api/v1/classrooms/[id]/analytics/export` accepts the
same filters plus `format=csv|json`. Classroom teachers and system admins receive
the same per-student/drilldown fields visible in the UI. Filters require that
individual-data access. Org admins receive aggregate-only exports with
individual rows redacted and assignments that have ever been targeted excluded,
preventing later audience widening from revealing an operator-controlled
singleton result.

## Deletion and retention

- Deleting a user cascades their classroom memberships and assignment completions.
- Deleting a classroom cascades assignments and completions.
- Assignment completion is user/classroom education data and should be included
  in account export/deletion logic according to the data-lifecycle matrix.

## Related docs

- [`../access/multi-tenancy.md`](../access/multi-tenancy.md) — tenant model, memberships, classroom schema, and cache keys.
- [`../access/rbac.md`](../access/rbac.md) — capability resolution.
- [`../analytics/tenant-reporting-privacy.md`](../analytics/tenant-reporting-privacy.md) — teacher/admin reporting visibility.
- [`learning-and-mastery.md`](./learning-and-mastery.md) — mastery and quiz signals that can appear in assignment analytics.
