/**
 * The /api/v1 endpoint registry: every client-facing operation, assembled from
 * the per-domain route modules in `./routes/`.
 */
import { coreEndpoints } from "./routes/core.ts";
import { readerEndpoints } from "./routes/reader.ts";
import { learningEndpoints } from "./routes/learning.ts";
import { collectionEndpoints } from "./routes/collections.ts";
import { accountEndpoints } from "./routes/account.ts";
import { classroomEndpoints } from "./routes/classroom.ts";
import { adminEndpoints } from "./routes/admin.ts";
import { authEndpoints } from "./routes/auth.ts";

export const endpoints = {
  ...coreEndpoints,
  ...authEndpoints,
  ...readerEndpoints,
  ...learningEndpoints,
  ...collectionEndpoints,
  ...accountEndpoints,
  ...classroomEndpoints,
  ...adminEndpoints,
} as const;

export type Endpoints = typeof endpoints;
export type EndpointId = keyof Endpoints;

/** All endpoints as a list (stable order). */
export const endpointList = Object.values(endpoints);
