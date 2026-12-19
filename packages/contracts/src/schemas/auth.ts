import { z } from "zod";
import { IsoDateTime } from "./common.ts";

export const DEVICE_PLATFORMS = ["ios", "android", "web", "other"] as const;
export const DevicePlatform = z.enum(DEVICE_PLATFORMS);

/** Describes the device a token is issued to (shown when listing sessions). */
export const DeviceInfo = z.object({
  name: z.string().trim().min(1).max(80),
  platform: DevicePlatform,
});

export const PasswordGrant = z.object({
  grantType: z.literal("password"),
  email: z.string().trim().min(3).max(320),
  password: z.string().min(1).max(128),
  device: DeviceInfo,
});

/** Exchange of a browser hand-off code (`/mobile/authorize`) using PKCE. */
export const AuthorizationCodeGrant = z.object({
  grantType: z.literal("authorization_code"),
  code: z.string().min(16).max(128),
  codeVerifier: z.string().min(43).max(128),
  redirectUri: z.string().min(1).max(200),
  device: DeviceInfo,
});

export const TokenRequest = z.discriminatedUnion("grantType", [PasswordGrant, AuthorizationCodeGrant]);
export type TokenRequest = z.infer<typeof TokenRequest>;

export const UserSummary = z.object({
  id: z.string(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  image: z.string().nullable(),
  role: z.string(),
});
export type UserSummary = z.infer<typeof UserSummary>;

export const TokenResponse = z.object({
  /** Opaque bearer token; send as `Authorization: Bearer <accessToken>`. */
  accessToken: z.string(),
  tokenType: z.literal("Bearer"),
  expiresAt: IsoDateTime,
  user: UserSummary,
});
export type TokenResponse = z.infer<typeof TokenResponse>;

// ---- browser credential flows (session cookie) -------------------------------

const Email = z.string().trim().min(3).max(320);
/** New passwords are not trimmed (spaces are significant). */
const NewPassword = z.string().min(12).max(128);
const OpaqueToken = z.string().min(1).max(500);

export const PasswordLoginBody = z.object({ email: Email, password: z.string().min(1).max(128) });
export const RegisterBody = z.object({
  email: Email,
  password: NewPassword,
  /** Blank names are treated as absent. */
  name: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((name) => name || undefined),
  /** Invitation token (invitation-only admission). */
  token: OpaqueToken.optional(),
});
/** `signed_in`: the account exists and a session cookie was set; `verification_sent`: check email. */
export const RegisterResult = z.object({
  ok: z.literal(true),
  outcome: z.enum(["signed_in", "verification_sent"]),
});
export const EmailTokenBody = z.object({ token: OpaqueToken });
export const ForgotPasswordBody = z.object({ email: Email });
export const ResetPasswordBody = z.object({ token: OpaqueToken, password: NewPassword });
/** Accepted for processing; the message never reveals whether the account exists. */
export const AcceptedNotice = z.object({ ok: z.literal(true), message: z.string() });
export const PublicInvitation = z.object({
  invitation: z.object({
    id: z.string(),
    status: z.enum(["pending", "accepted", "revoked", "expired", "invalid"]),
    maskedEmail: z.string().nullable(),
    expiresAt: IsoDateTime.nullable(),
  }),
});
export type PublicInvitation = z.infer<typeof PublicInvitation>;
