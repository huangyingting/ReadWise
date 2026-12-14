/**
 * Validator shapes for the shared API handler. `/api/v1` routes build these
 * from their contract's zod schemas (see `@/lib/api-v1/define-route`), so
 * client-provided data always passes through a schema before a handler sees it.
 */

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export type Schema<T> = (value: unknown, field?: string) => ValidationResult<T>;
