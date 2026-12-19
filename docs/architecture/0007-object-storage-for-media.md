---
type: "architecture"
status: "accepted"
last_updated: "2026-12-14"
description: "Architecture decision record for optional object storage and media metadata. Captures storage abstraction, graceful fallback, migration consequences, and media ownership."
---

# ADR-0007: Object storage for generated and imported media

- **Status:** Accepted
- **Date:** 2026-06-22 (revised 2026-12-14)
- **Related:** #307 (RW-049), #324 (RW-066)

## Media storage decision

```mermaid
flowchart TD
    n0["Create media asset"] --> n1["Storage abstraction"]
    n1["Storage abstraction"] --> n2["Content-addressed key"]
    n2["Content-addressed key"] --> n3["Object storage backend"]
    n3["Object storage backend"] --> n4["Access-checked serving"]
    n4["Access-checked serving"] --> n5["Lifecycle retirement"]
```
## Context

Article speech historically stored generated audio inline in the database. Future imported media, larger narration files, and offline assets would make database blobs expensive to back up and serve.

## Decision

Store generated and imported media in object storage, with database rows keeping
the canonical storage key, ownership, content type, lifecycle state, and only
derivation metadata used at runtime. Object size and checksum stay with the
storage backend; the content-addressed key already embeds the checksum. Access
should go through server-issued URLs or proxied responses that enforce article
visibility.

## Alternatives considered

- **Keep media in database:** Simple, but bloats backups and slows data operations.
- **Write media to local disk:** Not durable or portable across deployments.
- **Expose public bucket paths:** Easy to serve, but unsafe for private articles and tenant boundaries.

## Consequences

- Media delivery can scale independently of relational data.
- Cleanup jobs are needed for orphaned objects and regenerated derivatives.
- Private media access must reuse centralized article authorization rules.

## Implementation

- `apps/web/src/lib/storage/` provides the filesystem and Azure Blob adapters
  behind one interface, with content-addressed keys (`key.ts`); `MEDIA_STORAGE`
  selects the backend and local files are the fallback.
- The `MediaAsset` model and `apps/web/src/lib/media/` own asset lifecycle,
  retirement, and orphan cleanup (`npm run maintenance:orphan-narration -w
  @readwise/web`).
- Narration audio is served through `/api/v1/articles/{id}/speech/audio`,
  which applies the article access policy (ADR-0002).
