export * from "./endpoint.ts";
export * from "./endpoints.ts";
export * from "./client.ts";
export * from "./support.ts";
export * from "./openapi.ts";
export * from "./schemas/common.ts";
export * from "./schemas/auth.ts";
export * from "./schemas/me.ts";
export * from "./schemas/articles.ts";
export * from "./schemas/words.ts";
export * from "./schemas/study.ts";
export * from "./schemas/today.ts";
export * from "./schemas/highlights.ts";
export * from "./schemas/reader.ts";
export * from "./schemas/learning.ts";
export * from "./schemas/collections.ts";
export * from "./schemas/account.ts";
export * from "./schemas/classroom.ts";
export * from "./schemas/admin.ts";

/** Contract version; `/api/v1` paths carry the major version. */
export const CONTRACT_VERSION = "1.0.0";
