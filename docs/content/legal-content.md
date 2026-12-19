---
type: "design"
status: "current"
last_updated: "2026-12-14"
description: "Documents legal/static content ownership and release/update boundaries. Captures current responsibilities for terms, privacy, static routes, review cadence, and change control."
---

# Legal and Static Content Governance

> REF-075 — Consolidate legal/static pages, metadata, and manifest content
> governance.

## Legal content governance

```mermaid
flowchart LR
    n0["Static legal content"] --> n1["Site metadata"]
    n0["Static legal content"] --> n2["Owned copy modules"]
    n0["Static legal content"] --> n3["Review checklist"]
    n0["Static legal content"] --> n4["Change control"]
    n0["Static legal content"] --> n5["Release verification"]
```
## Overview

Legal, manifest, and static marketing copy are treated as **governed content**:
all strings live in one place, every page's metadata traces to a single module,
and this document records when a review is required.

| Governed module | What it owns |
|----------------|-------------|
| `apps/web/src/lib/copy/site.ts` | Product name, title template, site description, OG/Twitter copy, PWA manifest description |
| `apps/web/src/lib/copy/pages.ts` | Per-page `title` and `description` for every static route |
| `apps/web/src/lib/media/assets.ts` | All public asset paths (icons, fonts, offline pages) |
| `apps/web/src/components/legal/LegalPageShell.tsx` | Shared outer structure for Terms and Privacy pages |
| `apps/web/src/app/manifest.ts` | PWA manifest — reads from `copy/site` and `assets` |
| `apps/web/src/app/layout.tsx` | Root `<Metadata>` — reads from `copy/site` and `assets` |

## Static content inventory

### Legal pages

| Route | Page file | Metadata key | Last reviewed |
|-------|-----------|-------------|---------------|
| `/terms` | `apps/web/src/app/terms/page.tsx` | `copy/pages.terms` | December 2026 |
| `/privacy` | `apps/web/src/app/privacy/page.tsx` | `copy/pages.privacy` | December 2026 |

The December 2026 update describes the current product: email and password plus
Google and Microsoft sign-in, Web Push reminders, classes and what teachers can
see, the Azure OpenAI and Azure AI Speech data flows, export and deletion, and
the iOS/Android app (sign-in token in the device keychain). The copy was written
by the engineering team and has not been reviewed by counsel.

Both pages use `LegalPageShell` for consistent structure. Metadata is exported
via `@/lib/copy/pages` and is picked up by Next.js automatically.

### App manifest

`apps/web/src/app/manifest.ts` generates the PWA manifest at `/manifest.webmanifest`.
All values come from `@/lib/copy/site` and `@/lib/media/assets` — no inline strings.

### Root and landing metadata

`apps/web/src/app/layout.tsx` exports `metadata` using constants from `@/lib/copy/site`
and `@/lib/media/assets`. The landing page (`apps/web/src/app/page.tsx`) uses
`copy/pages.landing` for its title and description.

### Offline library page

`apps/web/src/app/(app)/offline/page.tsx` is a server page that checks the
session and renders the client `OfflineLibraryClient`. It exports no metadata,
so the root layout template applies.

## Content review checklist

Review and update legal/static content whenever **any** of the following
changes land:

### Privacy Policy

- [ ] A new **OAuth provider** is added or removed (section 4 — Third-party services)
- [ ] A new **AI provider** (e.g. Azure OpenAI, Azure Speech) is added, changed, or removed (section 4)
- [ ] A new category of **user data is collected** (section 1 — What we collect)
- [ ] **Data retention** behavior or the account-deletion flow changes (section 5)
- [ ] What **teachers can see** of a student's work changes (section 3)
- [ ] **Push notification** support is added or removed (sections 1 and 4)
- [ ] New **localStorage / sessionStorage / IndexedDB** keys that hold personal data are introduced (section 6)
- [ ] Third-party tracking or analytics are added (section 6)
- [ ] The **mobile app** stores new data on the device or requests a new permission (section 6)
- [ ] The **Settings → Privacy & account** path changes (section 5 link)

### Terms of Service

- [ ] The product scope or name changes (section 1 — Acceptance)
- [ ] Supported **news sources** change significantly (section 3 — Content)
- [ ] New **AI-generated features** are added (section 4 — AI-generated content)
- [ ] The **account suspension or termination** policy changes (section 5 — Accounts)

### App manifest / PWA metadata

- [ ] `SITE_NAME`, `MANIFEST_DESCRIPTION`, or theme color in `copy/site.ts` changes
- [ ] App icons are replaced or renamed (update `assets.ts`)
- [ ] The `start_url` or `display` mode changes in `manifest.ts`

### Site metadata and OG copy

- [ ] `SITE_DESCRIPTION`, `OG_TITLE`, or `OG_DESCRIPTION` in `copy/site.ts` changes
- [ ] The title template or default title changes
- [ ] OG/Twitter image or card type changes in `layout.tsx`
- [ ] Marketing claims (supported sources, feature list) in `page.tsx` diverge from actual behavior

## How to update legal copy

1. Edit the relevant section in `apps/web/src/app/terms/page.tsx` or
   `apps/web/src/app/privacy/page.tsx`.
2. Update the `lastUpdated` prop on `LegalPageShell` to the current month and
   year.
3. If the metadata title or description needs to change, update
   `apps/web/src/lib/copy/pages.ts`.
4. Run `npm run typecheck` and `npm test` to confirm nothing is broken.
5. Tick the applicable items in the checklist above and note the date in the
   table at the top of this file.

## How to add a new legal or static page

1. Create `apps/web/src/app/<route>/page.tsx`.
2. Add a metadata entry to `apps/web/src/lib/copy/pages.ts` and export it.
3. Import `LegalPageShell` if the page follows the legal layout; otherwise
   compose a custom layout.
4. Export `metadata` using the new `pages.*` constant.
5. Add the route to the table in this document.

