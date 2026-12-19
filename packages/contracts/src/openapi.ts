/**
 * OpenAPI 3.1 document generated from the endpoint registry.
 */
import { z } from "zod";
import type { Endpoint } from "./endpoint.ts";
import { pathParamNames } from "./endpoint.ts";
import { ErrorBody } from "./schemas/common.ts";

type JsonSchema = Record<string, unknown>;

function jsonSchema(schema: z.ZodType, io: "input" | "output"): JsonSchema {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, { io, unrepresentable: "any" }) as JsonSchema;
  return rest;
}

function objectProperties(schema: z.ZodType): { properties: Record<string, JsonSchema>; required: string[] } {
  const json = jsonSchema(schema, "input");
  return {
    properties: (json.properties ?? {}) as Record<string, JsonSchema>,
    required: (json.required ?? []) as string[],
  };
}

function parameters(endpoint: Endpoint): JsonSchema[] {
  const out: JsonSchema[] = [];
  const pathProps = endpoint.params ? objectProperties(endpoint.params).properties : {};
  for (const name of pathParamNames(endpoint.path)) {
    out.push({ name, in: "path", required: true, schema: pathProps[name] ?? { type: "string" } });
  }
  if (endpoint.query) {
    const { properties, required } = objectProperties(endpoint.query);
    for (const [name, schema] of Object.entries(properties)) {
      out.push({ name, in: "query", required: required.includes(name), schema });
    }
  }
  return out;
}

function operation(endpoint: Endpoint): JsonSchema {
  const errorResponse = { description: "Error", content: { "application/json": { schema: jsonSchema(ErrorBody, "output") } } };
  const success =
    endpoint.responseKind === "file"
      ? { description: "Success (file or media body)", content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } }
      : { description: "Success", content: { "application/json": { schema: jsonSchema(endpoint.response, "output") } } };
  return {
    operationId: endpoint.id,
    summary: endpoint.summary,
    ...(endpoint.capability ? { "x-capability": endpoint.capability } : {}),
    ...(endpoint.auth === "user" ? { security: [{ bearerAuth: [] }, { cookieAuth: [] }] } : { security: [] }),
    parameters: parameters(endpoint),
    ...(endpoint.body
      ? {
          requestBody: {
            required: true,
            content: { "application/json": { schema: jsonSchema(endpoint.body, "input") } },
          },
        }
      : {}),
    responses: {
      [String(endpoint.successStatus ?? 200)]: success,
      default: errorResponse,
    },
  };
}

/** Builds the OpenAPI document for `endpoints` (deterministic for a given registry). */
export function buildOpenApiDocument(endpoints: readonly Endpoint[], info: { version: string }): JsonSchema {
  const paths: Record<string, Record<string, JsonSchema>> = {};
  for (const endpoint of endpoints) {
    paths[endpoint.path] ??= {};
    paths[endpoint.path]![endpoint.method.toLowerCase()] = operation(endpoint);
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "ReadWise API",
      version: info.version,
      description: "Client-facing ReadWise API. Generated from packages/contracts; do not edit by hand.",
    },
    servers: [{ url: "/" }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", description: "Device token from POST /api/v1/auth/token." },
        cookieAuth: { type: "apiKey", in: "cookie", name: "__Secure-next-auth.session-token", description: "Web session cookie." },
      },
    },
    paths,
  };
}
