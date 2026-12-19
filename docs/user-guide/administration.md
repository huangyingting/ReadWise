---
type: "guide"
status: "current"
last_updated: "2026-12-15"
description: "For administrators: the admin area's dashboard and analytics, article management and moderation, content sources, people (members, invitations, organizations), operations health, content reports, background jobs, errors, and security."
---

# Administration

The admin area is for the people who run a ReadWise site. Administrators and
staff with a narrower role (Moderator, ContentEditor, or SupportAgent; see
[People](#people)) open it with **Admin** at the bottom of the sidebar, or
**Admin Panel** in the account menu. Its pages are grouped into **Insights**,
**Content**, **People**, and **Operations**; staff see only the pages their
role allows.

![The admin dashboard](./admin-dashboard.png)

## Insights

- **Dashboard:** counts of members, administrators, articles, published
  articles, tags, and tracked reads, and how many articles are in each
  processing state.
- **Analytics:** how people move from signing up to reading and practising,
  plus usage of AI features and their costs, with exports.

![Analytics](./admin-analytics.png)

**Web and app** on the same page compares the web app with the iPhone and
Android apps: active learners and how often they read, look up and save words,
translate, use the tutor, take quizzes, and review.

![Web and app usage](./admin-analytics-platforms.png)

## Content

**Articles** lists the library. Search and filter it, and open an article to
manage it.

![Article list](./admin-articles.png)

An article's page shows its status, review state, level, and source, and what
has been generated for it (translations, vocabulary, quiz questions, tags, and
narration). From there you can:

- **Rebuild AI content** to regenerate vocabulary, quizzes, and other derived
  content;
- review the article: correct its metadata, set the review verdict, and adjust
  quality flags (every change is recorded);
- manage adapted reading levels;
- take the article down or **Delete** it;
- **Force re-scrape** it from its source, after a dry-run preview. Readers'
  progress and highlights are kept, and the current version stays live if the
  new one fails.

![Managing one article](./admin-article.png)

The other content pages:

| Page | Use it to |
| --- | --- |
| **Series** | Create and edit curated reading series. |
| **Sources** | Turn content providers on or off and check their health. |
| **Discovery** | Manage the feeds and listing pages ReadWise checks for new articles. |
| **Review** | Approve or reject articles that discovery found before they are published. |
| **Conflicts** | Resolve cases where two articles appear to be the same story. |
| **Deleted** | Find articles removed at their source and recover them if needed. |
| **Tags** | Rename, merge, or delete tags. |

## People

**Members** lists every account with its role, join date, and reading activity.
Change a member's role from the list, or choose **View & support** for support
actions on one account: sign the member out everywhere, export their data,
repair their imported articles, or **Resend sign-in help**, which emails them
a password-reset link valid for one hour (members who sign in only with Google
or Microsoft have no password to reset). **Remove** permanently deletes the account with all of
its progress, saved words, and sessions.

![Members](./admin-members.png)

The site roles are:

| Role | Can |
| --- | --- |
| **Reader** | Use ReadWise as a learner (the default). |
| **Moderator** | Review and moderate articles. |
| **ContentEditor** | Manage articles and tags. |
| **SupportAgent** | Use support tools, view analytics, and triage errors. |
| **Admin** | Everything, including members, organizations, jobs, and security. |

Teachers are not a site role: teaching rights come from an organization's
membership roles, which organization administrators manage on the Teaching
page (see [Teaching with ReadWise](./teaching.md)).

- **Invitations:** when your site is invitation-only, invite people by email
  and revoke pending invitations here. Each invitation is for one email
  address and expires after seven days. When anyone may sign up, this page
  says that invitations are turned off.
- **Organizations:** see every organization with its members and classrooms.

![Organizations](./admin-organizations.png)

## Operations

**Health** answers "is the site working?" at a glance: the database, the
background worker, the job queue, errors, account email, and AI each show
**OK**, **Warning**, or **Failing** with a short explanation and a link to the
page with the details.

![Operations health](./admin-operations.png)

**Reports** collects problems reported with articles, such as broken text or a
wrong level. Filter by status, then **Resolve** or **Dismiss** each report.

![Content reports](./admin-reports.png)

**Jobs** shows background work such as processing new articles, generating
narration, and sending reminders, with counts by status. Filter the list, open
failed jobs to see the error, and **Retry**, **Cancel**, or **Archive** jobs.
**Backfill & rebuild** queues jobs to regenerate content for many articles at
once.

![Background jobs](./admin-jobs.png)

**Errors** lists the errors the site, the background worker, and the apps
have run into, grouped so that repeats of the same problem appear once. Choose
a time window, filter by status or source, or tick **New in this release** to
see what the latest update introduced. A **Regressed** badge marks an error
that came back after it was resolved. When a user quotes a reference from an
error message, search for it to find the error. Open an error for its daily
trend and recent occurrences, then **Resolve** it once it is fixed, **Ignore**
it if it is expected, or **Reopen** it.

![Errors](./admin-errors.png)

![One error with its daily trend and recent occurrences](./admin-error.png)

**Security** lists security events (such as blocked requests) and the audit
log of administrative actions.
