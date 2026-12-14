/**
 * Build-time configuration. `EXPO_PUBLIC_*` values are inlined by the bundler
 * (see eas.json for per-profile values).
 */

/** Origin of the ReadWise server, without a trailing slash. */
export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3000").replace(/\/+$/, "");
