/**
 * The /api/v1 endpoint registry: every client-facing operation, assembled from
 * the per-domain route modules in `./routes/`.
 */
import { coreEndpoints } from "./routes/core";
import { readerEndpoints } from "./routes/reader";
import { learningEndpoints } from "./routes/learning";
import { collectionEndpoints } from "./routes/collections";
import { accountEndpoints } from "./routes/account";
import { classroomEndpoints } from "./routes/classroom";
import { adminEndpoints } from "./routes/admin";
import { authEndpoints } from "./routes/auth";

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
