/**
 * Browser credential flows: password sign-in, registration, email
 * verification, password reset, and invitation lookup. Successful sign-ins set
 * the web session cookie; native clients use `createToken` instead.
 */
import { defineEndpoint } from "../endpoint.ts";
import { Ok } from "../schemas/common.ts";
import {
  AcceptedNotice,
  EmailTokenBody,
  ForgotPasswordBody,
  PasswordLoginBody,
  PublicInvitation,
  RegisterBody,
  RegisterResult,
  ResetPasswordBody,
} from "../schemas/auth.ts";

export const authEndpoints = {
  signInWithPassword: defineEndpoint({
    id: "signInWithPassword",
    method: "POST",
    path: "/api/v1/auth/password/login",
    auth: "public",
    summary: "Sign in with email and password; sets the session cookie.",
    body: PasswordLoginBody,
    response: Ok,
  }),
  register: defineEndpoint({
    id: "register",
    method: "POST",
    path: "/api/v1/auth/register",
    auth: "public",
    summary: "Create an account: with an invitation it signs in at once, otherwise a verification email is sent.",
    body: RegisterBody,
    response: RegisterResult,
  }),
  verifyEmail: defineEndpoint({
    id: "verifyEmail",
    method: "POST",
    path: "/api/v1/auth/verify-email",
    auth: "public",
    summary: "Complete a public registration from its email link; sets the session cookie.",
    body: EmailTokenBody,
    response: Ok,
  }),
  requestPasswordReset: defineEndpoint({
    id: "requestPasswordReset",
    method: "POST",
    path: "/api/v1/auth/password/forgot",
    auth: "public",
    successStatus: 202,
    summary: "Email a password-reset link if a password account exists.",
    body: ForgotPasswordBody,
    response: AcceptedNotice,
  }),
  resetPassword: defineEndpoint({
    id: "resetPassword",
    method: "POST",
    path: "/api/v1/auth/password/reset",
    auth: "public",
    summary: "Set a new password from a reset link.",
    body: ResetPasswordBody,
    response: Ok,
  }),
  inspectInvitation: defineEndpoint({
    id: "inspectInvitation",
    method: "POST",
    path: "/api/v1/auth/invitation",
    auth: "public",
    summary: "Look up an invitation by its token (status and masked email only).",
    body: EmailTokenBody,
    response: PublicInvitation,
  }),
} as const;
