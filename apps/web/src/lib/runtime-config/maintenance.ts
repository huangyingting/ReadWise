import {
  defineFeatureConfig,
  envValue,
  issue,
  type ConfigCheckReport,
  type FeatureConfig,
} from "./env";

const RETENTION_WORKER_ENV = "RETENTION_WORKER_SECRET";
const OPS_HEALTH_ENV = "OPS_HEALTH_SECRET";
const MIN_SECRET_LENGTH = 32;

/** A bearer secret for a scheduled-workflow hook under `/api/*`. */
export type BearerSecretConfig = {
  secret: string;
};

/** Kept for existing callers; the retention hook's secret. */
export type RetentionWorkerConfig = BearerSecretConfig;

function readBearerSecret(env: string): BearerSecretConfig | null {
  const secret = envValue(env);
  if (!secret || secret.length < MIN_SECRET_LENGTH) return null;
  return { secret };
}

function inspectBearerSecret(env: string, tooShortCode: string): ConfigCheckReport {
  const secret = envValue(env);
  if (!secret) {
    return {
      status: "unconfigured",
      configured: false,
      required: false,
      env: [env],
      missing: [],
      issues: [],
    };
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    return {
      status: "degraded",
      configured: false,
      required: false,
      env: [env],
      missing: [],
      issues: [
        issue(
          "warning",
          tooShortCode,
          `${env} must contain at least ${MIN_SECRET_LENGTH} characters.`,
          [env],
        ),
      ],
    };
  }
  return {
    status: "configured",
    configured: true,
    required: false,
    env: [env],
    missing: [],
    issues: [],
  };
}

export const retentionWorkerConfig: FeatureConfig<RetentionWorkerConfig> =
  defineFeatureConfig(() => readBearerSecret(RETENTION_WORKER_ENV));

export function inspectRetentionWorkerConfig(): ConfigCheckReport {
  return inspectBearerSecret(RETENTION_WORKER_ENV, "retention_worker_secret_too_short");
}

/** Secret for `GET /api/ops/health`, called by the scheduled `Ops health` workflow (#1342). */
export const opsHealthConfig: FeatureConfig<BearerSecretConfig> =
  defineFeatureConfig(() => readBearerSecret(OPS_HEALTH_ENV));

export function inspectOpsHealthConfig(): ConfigCheckReport {
  return inspectBearerSecret(OPS_HEALTH_ENV, "ops_health_secret_too_short");
}
