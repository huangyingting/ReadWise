---
type: "reference"
status: "current"
last_updated: "2026-12-15"
description: "Documents invitation-only and public account admission, password registration and recovery, encrypted GitHub Actions email queueing, explicit social-account linking, admin invitation operations, bootstrap, rate limits, and retention."
---

# Account admission and authentication methods

Account Admission decides whether a person may create a new global ReadWise
User. It is separate from sign-in: an existing User may authenticate with a
Password Credential and any explicitly Linked Social Accounts.

This document is the source of truth for ReadWise's admission and
authentication-method behavior; [authentication](../platform/authentication.md)
covers sessions and device tokens.

## Admission flow

```mermaid
flowchart TD
    n0["Account Admission Mode"] --> n1{"Invitation-only?"}
    n1 -->|yes| n2["Admin creates email-bound Account Invitation"]
    n2 --> n3["Invitee claims token with matching email + password"]
    n1 -->|no, Public| n4["Person submits email + password"]
    n4 --> n5["Email verification link"]
    n5 --> n6["Verified email creates User"]
    n3 --> n7["Database session"]
    n6 --> n7
    n7 --> n8["Optional social account linking in Settings"]
```

## Account Admission Modes

`ACCOUNT_ADMISSION_MODE` accepts exactly two values:

| Mode | New User policy |
| --- | --- |
| `invitation-only` | Requires a pending, unexpired Account Invitation whose normalized email exactly matches the registration email. This is the default and invalid values fail closed to it. |
| `public` | Anyone may begin registration, but the User is not created until the email verification token is consumed. The account-mail workflow is required for a usable flow. |

There is no runtime “test mode.” Tests select one of the real policies.

## Password registration and sign-in

Password Credentials use Node's built-in `scrypt` with a random salt. Passwords
must be 12–128 characters. Plaintext passwords are never persisted or logged.

The project keeps NextAuth's database-session strategy. Password endpoints do
not use the NextAuth Credentials provider; after successful password
authentication they create a normal `Session` row and set the same hardened
NextAuth-compatible cookie:

- HttpOnly;
- `SameSite=Lax`;
- `Secure` with the `__Secure-` prefix in production;
- path `/`.

Public registration stores a short-lived pending registration containing the
password hash and verification-token hash. No User exists before verification.
Responses remain generic when an email already belongs to a User.

## Invitations

An Account Invitation is bound to one normalized email and defaults to a
seven-day lifetime. Only one pending invitation may exist for an email.

- Raw invitation tokens are returned only on create/rotate and may be emailed or
  copied once by an administrator.
- The database stores only a SHA-256 token hash.
- Claiming is atomic: User, Password Credential, invitation acceptance, and
  Session are committed together.
- Wrong-email claims do not consume the invitation.
- Accepted, revoked, expired, or rotated tokens cannot be reused.
- `/admin/invitations` and its APIs require `members.manage`.
- Audit records contain invitation ids, state, delivery outcome, and expiry only;
  they never contain recipient email or secret links.

Classroom join codes are not account invitations: they enroll an existing
signed-in user in a classroom and never create a User or bypass the admission
mode (see [Classroom join codes](multi-tenancy.md#classroom-join-codes-1309)).
In Invitation-only mode a student without an account still needs an Account
Invitation first; classroom-scoped invitation onboarding is not implemented.

Email queueing is optional in Invitation-only mode because the admin UI exposes
the one-time link after create/rotate. Without the workflow, forgotten-password
recovery is unavailable.

## Password recovery

`POST /api/v1/auth/password/forgot` always returns the same accepted response,
whether or not a Password Credential exists. A real credential receives a
single-use, one-hour reset link when email delivery is available.

Successful reset:

1. replaces the Password Credential hash;
2. clears the reset-token hash and expiry;
3. deletes every active Session for the User.

An authenticated social-only User may add a Password Credential in Settings.
An existing password user must prove the current password before changing it.

## Linked Social Accounts

Google and Azure AD are optional additional authentication methods. They never
create a ReadWise User.

- An unauthenticated social sign-in succeeds only when the exact
  `(provider, providerAccountId)` is already linked.
- An authenticated User may start linking from Settings.
- Linking requires the provider's verified normalized email to match the current
  User email.
- Google must report `email_verified=true`.
- Azure AD must provide both the OIDC subject and email.
- Automatic email-based account linking is disabled;
  `allowDangerousEmailAccountLinking` is not enabled.

This prevents an unlinked provider identity from taking over an existing
email-matching User.

## Operator bootstrap

No browser visitor is promoted automatically. Create the first administrator
explicitly:

```bash
printf '%s\n' "$READWISE_ADMIN_PASSWORD" |
  npm run bootstrap:admin -w @readwise/web -- \
  --email admin@example.com \
  --name "ReadWise Admin" \
  --password-stdin
```

The command refuses to change access after any Admin exists. When no Admin
exists, it either creates a verified Admin with a Password Credential or
promotes the matching existing User and replaces/adds that credential. The
password is accepted only through standard input and never appears in process
arguments or output.

## API surface

| Endpoint | Access | Purpose |
| --- | --- | --- |
| `POST /api/v1/auth/register` | Public | Invitation claim or public pending registration, depending on mode. |
| `POST /api/v1/auth/verify-email` | Public | Consume a public-registration verification token and create a Session. |
| `POST /api/v1/auth/password/login` | Public | Authenticate a Password Credential and create a Session. |
| `POST /api/v1/auth/password/forgot` | Public | Request a generic, anti-enumeration reset outcome. |
| `POST /api/v1/auth/password/reset` | Public | Consume a reset token and revoke existing Sessions. |
| `POST /api/v1/auth/invitation` | Public | Inspect a token through a masked, secret-free invitation view. |
| `POST /api/account-mail/tick` | Worker bearer secret (outside `/api/v1`) | Check configuration, atomically claim up to ten encrypted-outbox messages, or acknowledge a claimed message. |
| `GET /api/v1/account/auth-methods` | Session | List password presence and linked provider names. |
| `PUT /api/v1/account/password` | Session | Add or change the current User's Password Credential. Changing an existing password deletes every other web session and app device token, keeping the caller's. |
| `GET`, `POST /api/v1/admin/invitations` | `members.manage` | List or create Account Invitations. |
| `POST /api/v1/admin/invitations/{id}/rotate` | `members.manage` | Invalidate the old token and issue a new one. |
| `DELETE /api/v1/admin/invitations/{id}` | `members.manage` | Revoke a pending invitation. |

State-changing routes use the shared same-origin/CSRF guard. Public auth
requests are rate-limited by both trusted-proxy-aware IP key and a SHA-256
normalized-email key where an email is available.

## Email and runtime configuration

| Variable | Default / behavior |
| --- | --- |
| `ACCOUNT_ADMISSION_MODE` | `invitation-only`; accepts `invitation-only` or `public`. |
| `ACCOUNT_MAIL_WORKFLOW_ENABLED` | `false`; must be `true` before account mail is queued. |
| `ACCOUNT_MAIL_WORKER_SECRET` | Shared bearer credential used only by the private sender workflow and `/api/account-mail/tick`. |
| `ACCOUNT_ADMISSION_RETENTION_DAYS` | `90`; retention for terminal invitation records. |
| `RATE_LIMIT_AUTH_REQUESTS` | `10` per shared rate-limit window by default. Also bounds classroom join-code attempts (per user, and failed attempts per IP). |
| `APP_URL` | Preferred public origin for generated invitation, verification, and reset links. Falls back to `NEXT_PUBLIC_APP_URL`, `NEXTAUTH_URL`, then `NEXT_PUBLIC_SITE_URL`. |

Leave invitation expiry blank to use the seven-day default. The admin UI exposes
an optional native date/time picker only when a custom expiry is needed.

`/api/ready` reports Account Admission and email delivery independently. Public
mode without both workflow settings is degraded. Invalid admission mode is a
blocking auth configuration error.

Invitation, verification, and reset messages are encrypted with AES-256-GCM
using a key derived from `NEXTAUTH_SECRET`, then committed in the same database
transaction as the matching token hash. Recipient, subject, body, and secret
link never appear in plaintext outbox columns, logs, audit metadata, workflow
inputs, or artifacts.

The `vibewatch/sendmail` worker on the webstack VM polls the authenticated
broker about every 30 seconds. Claims atomically move a row from `pending` to
`sending`, count the attempt, and carry a random fencing token. Before returning a message, ReadWise confirms the
invitation, pending registration, or password-reset hash is still current and
unexpired. Rotation, revocation, consumption, or expiry therefore invalidates
stale queued links.

The worker terminally acknowledges `sent`, `failed`, or `unconfirmed`. A lost
or ambiguous SMTP acknowledgement is never retried automatically, and an
abandoned 15-minute claim becomes `unconfirmed`. Because the claim response
advertises `supportsDeferred`, the worker acknowledges a temporary refusal by the
recipient's server (greylisting, a 4xx reply, an unreachable MX) as `deferred`:
nothing was delivered, so the row returns to `pending` with its payload and
`nextAttemptAt` set 5, 15, 30 or 60 minutes ahead, then every 2 hours, and its
link is re-checked at the next claim. After six attempts, or when the retry would
fall after the link's expiry, it becomes `failed`. Every terminal transition
clears the encrypted payload. Invitation create/rotate still preserves the
one-time copy-link fallback for administrators.

## Retention and privacy

`npm run maintenance:retention -w @readwise/web -- --execute`:

- deletes expired pending registrations;
- clears expired password-reset token hashes;
- deletes expired or terminal account-mail outbox records after clearing their
  encrypted payloads;
- deletes terminal Account Invitations older than
  `ACCOUNT_ADMISSION_RETENTION_DAYS`;
- deletes device sessions and device hand-off codes that expired more than
  `ACCOUNT_ADMISSION_RETENTION_DAYS` ago (the `device-auth` area; see
  [authentication](../platform/authentication.md#device-tokens-for-native-apps)).

Production invokes the same shared maintenance policy daily through
`POST /api/maintenance/retention`, authenticated by
`RETENTION_WORKER_SECRET`. Scheduled calls execute cleanup; manual GitHub
workflow dispatch defaults to a count-only dry run.

Password hashes, reset tokens, invitation tokens, Session tokens, provider
tokens, email addresses, and secret links must never appear in logs, analytics,
audit metadata, or error context. User deletion cascades the Password Credential;
Account Invitation inviter/acceptor references use `SetNull` so the operational
record can follow its retention policy.

## Tests

Core coverage lives in:

- `apps/web/tests/account-admission*.test.ts`;
- `apps/web/tests/db/account-admission.test.ts`;
- `apps/web/tests/auth-bootstrap.test.ts`;
- `apps/web/tests/auth-providers.test.ts`;
- `apps/web/tests/auth-security-backend.test.ts`.
