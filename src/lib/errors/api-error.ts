/** Optional machine-readable context sent alongside a controlled error. */
export type ApiErrorExtra = {
  /** Stable reason a client branches on (e.g. `stale`, `illegal`). */
  code?: string;
  /** Non-sensitive structured context: ids, enums, counts — never content. */
  details?: Record<string, unknown>;
};

/** Throw from a route/service boundary to return a controlled client-safe error. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly details: Record<string, unknown> | undefined;

  constructor(status: number, message: string, extra: ApiErrorExtra = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = extra.code;
    this.details = extra.details;
  }
}
