/**
 * Runtime readiness validation — composes all domain config checks (server-only).
 *
 * IMPORTANT: never import from a Client Component.
 */
import {
  envValue,
  evaluateOptional,
  evaluateRequired,
  httpUrlIssue,
  issue,
  type ConfigCheckReport,
  type ConfigIssue,
  type RuntimeConfigReport,
} from "./env";
import { isSupportedDatabaseUrl } from "@/lib/database/database-provider-policy.mjs";
import { isValidVapidSubject } from "./push";
import { prismaSchemaMismatchIssue } from "./database";
import { azureStorageConfig } from "./storage";
import {
  inspectAccountAdmissionConfig,
  inspectEmailDeliveryConfig,
} from "./account-admission";
import { inspectOpsHealthConfig, inspectRetentionWorkerConfig } from "./maintenance";
import { aiServicesIdentityEnv, azureAuthMode, decodeCertificatePem } from "./azure-auth";

const SUPPORTED_SPEECH_OUTPUT_FORMATS = new Set([
  "audio-16khz-32kbitrate-mono-mp3",
  "audio-16khz-128kbitrate-mono-mp3",
  "audio-24khz-48kbitrate-mono-mp3",
  "audio-24khz-96kbitrate-mono-mp3",
  "audio-48khz-96kbitrate-mono-mp3",
]);

const TUNING_ENV = [
  "AI_REQUEST_TIMEOUT_MS",
  "AI_MAX_RETRIES",
  "SPEECH_TIMEOUT_MS",
  "RATE_LIMIT_AI_REQUESTS",
  "RATE_LIMIT_LOOKUP_REQUESTS",
  "RATE_LIMIT_PUBLIC_REQUESTS",
  "RATE_LIMIT_IMPORT_REQUESTS",
  "RATE_LIMIT_ADMIN_JOB_REQUESTS",
  "RATE_LIMIT_AUTH_REQUESTS",
  "RATE_LIMIT_WINDOW_MS",
  "DB_QUERY_TIMING_ENABLED",
  "DB_SLOW_QUERY_THRESHOLD_MS",
  "LOG_LEVEL",
];

const POSITIVE_INTEGER_TUNING_ENV = [
  "AI_REQUEST_TIMEOUT_MS",
  "SPEECH_TIMEOUT_MS",
  "RATE_LIMIT_AI_REQUESTS",
  "RATE_LIMIT_LOOKUP_REQUESTS",
  "RATE_LIMIT_PUBLIC_REQUESTS",
  "RATE_LIMIT_IMPORT_REQUESTS",
  "RATE_LIMIT_ADMIN_JOB_REQUESTS",
  "RATE_LIMIT_AUTH_REQUESTS",
  "RATE_LIMIT_WINDOW_MS",
  "DB_SLOW_QUERY_THRESHOLD_MS",
];

const BOOLEAN_TUNING_ENV = ["DB_QUERY_TIMING_ENABLED"] as const;
const BOOLEAN_TUNING_VALUES = new Set(["1", "true", "yes", "on", "0", "false", "no", "off"]);

const LOCAL_STORAGE_ENV = ["MEDIA_STORAGE", "MEDIA_STORAGE_DIR"];
const AZURE_STORAGE_ENV = [
  "MEDIA_STORAGE",
  "AZURE_STORAGE_CONNECTION_STRING",
  "AZURE_STORAGE_ACCOUNT",
  "AZURE_STORAGE_KEY",
  "AZURE_STORAGE_CONTAINER",
];

function evaluateTuning(): ConfigCheckReport {
  const issues: ConfigIssue[] = [];

  const positiveInt = (name: string) => {
    const value = envValue(name);
    if (!value) return;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      issues.push(
        issue("warning", "invalid_positive_integer", `${name} must be a positive integer; default will be used.`, [name]),
      );
    }
  };
  for (const name of POSITIVE_INTEGER_TUNING_ENV) positiveInt(name);

  for (const name of BOOLEAN_TUNING_ENV) {
    const value = envValue(name);
    if (value && !BOOLEAN_TUNING_VALUES.has(value.toLowerCase())) {
      issues.push(
        issue("warning", "invalid_boolean", `${name} must be true/false, 1/0, on/off, or yes/no; default will be used.`, [name]),
      );
    }
  }

  const retries = envValue("AI_MAX_RETRIES");
  if (retries) {
    const parsed = Number(retries);
    if (!Number.isInteger(parsed) || parsed < 0) {
      issues.push(
        issue("warning", "invalid_nonnegative_integer", "AI_MAX_RETRIES must be a non-negative integer; default will be used.", [
          "AI_MAX_RETRIES",
        ]),
      );
    }
  }

  const level = envValue("LOG_LEVEL");
  if (level && !["debug", "info", "warn", "error"].includes(level.toLowerCase())) {
    issues.push(
      issue("warning", "invalid_log_level", "LOG_LEVEL must be one of debug, info, warn, or error; info will be used.", [
        "LOG_LEVEL",
      ]),
    );
  }

  return {
    status: issues.length ? "degraded" : "ok",
    configured: issues.length === 0,
    required: false,
    env: [...TUNING_ENV],
    missing: [],
    issues,
  };
}

function localStorageReport(): ConfigCheckReport {
  return {
    status: "configured",
    configured: true,
    required: false,
    env: [...LOCAL_STORAGE_ENV],
    missing: [],
    issues: [],
  };
}

function azureStorageReport(): ConfigCheckReport {
  if (azureStorageConfig() !== null) {
    return {
      status: "configured",
      configured: true,
      required: false,
      env: [...AZURE_STORAGE_ENV],
      missing: [],
      issues: [],
    };
  }

  return {
    status: "degraded",
    configured: false,
    required: false,
    env: [...AZURE_STORAGE_ENV],
    missing: ["AZURE_STORAGE_CONNECTION_STRING or AZURE_STORAGE_ACCOUNT+AZURE_STORAGE_KEY"],
    issues: [
      issue(
        "warning",
        "azure_storage_creds_missing",
        "MEDIA_STORAGE=azure but credentials are missing; speech audio will not be persisted until Azure Storage is configured.",
        ["AZURE_STORAGE_CONNECTION_STRING", "AZURE_STORAGE_ACCOUNT", "AZURE_STORAGE_KEY"],
      ),
    ],
  };
}

function removedDatabaseStorageReport(): ConfigCheckReport {
  return {
    status: "degraded",
    configured: true,
    required: false,
    env: [...LOCAL_STORAGE_ENV],
    missing: [],
    issues: [
      issue("warning", "database_storage_removed", "MEDIA_STORAGE=database is no longer supported; local filesystem storage will be used instead.", ["MEDIA_STORAGE"]),
    ],
  };
}

function unknownStorageReport(storageModeRaw: string): ConfigCheckReport {
  return {
    status: "degraded",
    configured: true,
    required: false,
    env: [...LOCAL_STORAGE_ENV],
    missing: [],
    issues: [
      issue("warning", "unknown_storage_kind", `MEDIA_STORAGE="${storageModeRaw}" is not a known backend; local filesystem storage will be used instead.`, ["MEDIA_STORAGE"]),
    ],
  };
}

function evaluateStorage(): ConfigCheckReport {
  const storageModeRaw = (envValue("MEDIA_STORAGE") ?? "").toLowerCase();
  if (!storageModeRaw || storageModeRaw === "filesystem" || storageModeRaw === "local") {
    return localStorageReport();
  }
  if (storageModeRaw === "azure") return azureStorageReport();
  if (storageModeRaw === "database") return removedDatabaseStorageReport();
  return unknownStorageReport(storageModeRaw);
}

/** A certificate is set but is not a PEM containing a private key. */
function aiCertificateIssue(): ConfigIssue | null {
  const certificate = envValue("AZURE_AI_CLIENT_CERTIFICATE");
  return certificate && !decodeCertificatePem(certificate)
    ? issue(
        "warning",
        "invalid_ai_client_certificate",
        "AZURE_AI_CLIENT_CERTIFICATE must be a PEM (or base64-encoded PEM) that includes the private key.",
        ["AZURE_AI_CLIENT_CERTIFICATE"],
      )
    : null;
}

function validateRuntimeSections() {
  const database = evaluateRequired(["DATABASE_URL"], [
    (values) =>
      isSupportedDatabaseUrl(values.DATABASE_URL)
        ? null
        : issue("error", "invalid_database_url", "DATABASE_URL must be a SQLite file: URL or PostgreSQL URL.", [
            "DATABASE_URL",
          ]),
    () => prismaSchemaMismatchIssue(),
  ]);
  database.env.push("PRISMA_SCHEMA_PATH");

  const auth = evaluateRequired(["NEXTAUTH_SECRET", "NEXTAUTH_URL"], [
    (values) =>
      /^(replace-with|your-|changeme|change-me)/i.test(values.NEXTAUTH_SECRET)
        ? issue("error", "placeholder_secret", "NEXTAUTH_SECRET must be replaced with a real random secret.", [
            "NEXTAUTH_SECRET",
          ])
        : null,
    (values) =>
      values.NEXTAUTH_SECRET.length < 32
        ? issue("error", "weak_secret", "NEXTAUTH_SECRET must be at least 32 characters.", ["NEXTAUTH_SECRET"])
        : null,
    (values) => httpUrlIssue("NEXTAUTH_URL", values.NEXTAUTH_URL),
  ]);

  const aiEntra = azureAuthMode("AZURE_OPENAI_AUTH") === "entra";
  const ai = evaluateOptional(
    [
      "AZURE_OPENAI_ENDPOINT",
      ...(aiEntra ? aiServicesIdentityEnv() : ["AZURE_OPENAI_API_KEY"]),
      "AZURE_OPENAI_DEPLOYMENT",
      "AZURE_OPENAI_API_VERSION",
    ],
    [
      () => (aiEntra ? aiCertificateIssue() : null),
      (values) =>
        values.AZURE_OPENAI_ENDPOINT
          ? httpUrlIssue("AZURE_OPENAI_ENDPOINT", values.AZURE_OPENAI_ENDPOINT, "warning")
          : null,
      (values) =>
        values.AZURE_OPENAI_API_VERSION && !/^\d{4}-\d{2}-\d{2}(-preview)?$/.test(values.AZURE_OPENAI_API_VERSION)
          ? issue("warning", "invalid_api_version", "AZURE_OPENAI_API_VERSION should look like YYYY-MM-DD or YYYY-MM-DD-preview.", [
              "AZURE_OPENAI_API_VERSION",
            ])
          : null,
    ],
  );
  // AI_PROVIDER and AI_MODERATION_ENABLED are visible tuning knobs for this section.
  ai.env.push("AI_PROVIDER", "AI_MODERATION_ENABLED");

  const speechEntra = azureAuthMode("AZURE_SPEECH_AUTH") === "entra";
  const speech = evaluateOptional(
    speechEntra
      ? ["AZURE_SPEECH_REGION", "AZURE_SPEECH_ENDPOINT", ...aiServicesIdentityEnv()]
      : ["AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION"],
    [
    () => (speechEntra ? aiCertificateIssue() : null),
    (values) =>
      speechEntra && values.AZURE_SPEECH_ENDPOINT
        ? httpUrlIssue("AZURE_SPEECH_ENDPOINT", values.AZURE_SPEECH_ENDPOINT, "warning")
        : null,
    (values) =>
      values.AZURE_SPEECH_REGION && !/^[a-z][a-z0-9-]*$/i.test(values.AZURE_SPEECH_REGION)
        ? issue("warning", "invalid_speech_region", "AZURE_SPEECH_REGION should be an Azure region slug such as eastus.", [
            "AZURE_SPEECH_REGION",
          ])
        : null,
    () => {
      const format = envValue("AZURE_SPEECH_OUTPUT_FORMAT");
      return format && !SUPPORTED_SPEECH_OUTPUT_FORMATS.has(format)
        ? issue("warning", "unsupported_speech_format", "AZURE_SPEECH_OUTPUT_FORMAT is unsupported; default mp3 output will be used.", [
            "AZURE_SPEECH_OUTPUT_FORMAT",
          ])
        : null;
    },
  ]);

  const push = evaluateOptional(["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"], [
    (values) =>
      values.VAPID_SUBJECT && !isValidVapidSubject(values.VAPID_SUBJECT)
        ? issue("warning", "invalid_vapid_subject", "VAPID_SUBJECT should be a mailto: address or URL.", ["VAPID_SUBJECT"])
        : null,
  ]);

  const googleOAuth = evaluateOptional(["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]);
  const azureAdOAuth = evaluateOptional(["AZURE_AD_CLIENT_ID", "AZURE_AD_CLIENT_SECRET", "AZURE_AD_TENANT_ID"]);
  const email = inspectEmailDeliveryConfig();
  const accountAdmission = inspectAccountAdmissionConfig();
  const retentionMaintenance = inspectRetentionWorkerConfig();
  const opsHealth = inspectOpsHealthConfig();
  const admissionError = accountAdmission.issues.find(
    (item) => item.severity === "error",
  );
  if (admissionError) {
    auth.issues.push(admissionError);
    auth.configured = false;
    auth.status = "malformed";
  }

  const storage = evaluateStorage();

  const scraper = evaluateOptional(["SCRAPER_MAX_BYTES", "SCRAPER_TIMEOUT_MS", "SCRAPER_HTML_NORMALIZE"]);

  const tuning = evaluateTuning();

  return {
    required: { database, auth },
    optional: {
      ai,
      speech,
      push,
      googleOAuth,
      azureAdOAuth,
      email,
      accountAdmission,
      retentionMaintenance,
      opsHealth,
      storage,
      scraper,
    },
    tuning,
  };
}

export function validateRuntimeConfig(): RuntimeConfigReport {
  const sections = validateRuntimeSections();
  const allChecks = [
    ...Object.values(sections.required),
    ...Object.values(sections.optional),
    sections.tuning,
  ];
  const errors = allChecks.flatMap((check) => check.issues.filter((item) => item.severity === "error"));
  const warnings = allChecks.flatMap((check) => check.issues.filter((item) => item.severity === "warning"));
  const ready = Object.values(sections.required).every((check) => check.configured);

  return {
    ...sections,
    ready,
    status: ready ? "ready" : "unavailable",
    checkedAt: new Date().toISOString(),
    errors,
    warnings,
  };
}
