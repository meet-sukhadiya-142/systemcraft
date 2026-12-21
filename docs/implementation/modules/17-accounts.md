# 17 · Accounts and recovery (ACC)

> **Module guide** · owner **E4**; **E2** builds the screens and **E1** the deletion and export · area: Platform (M1) · **proposed for platform milestone M1, after the hackathon** · [all modules](./README.md) · [roadmap](../ROADMAP.md#platform-milestone-m1) · [contracts](../CONTRACTS.md#12-proposed-contracts-platform-milestone-m1)
>
> Lets people look after their own accounts: recover a forgotten password, verify and change their email, change their password and name, export their data and delete the account. It also adds the email port these flows need. Sign-in, sessions and roles stay in [Identity](./07-identity.md), unchanged (D-31).

## 1. Scope

| | |
|---|---|
| **Owns** | The email port (`file` and `smtp` transports, plain-text templates); account tokens (password reset, email verification, email change); password recovery; profile, password and email changes; account deletion and data export; the account screens |
| **Paths** | `backend/src/modules/accounts/**`, `database/src/schema/accounts.ts`, `core/domain/src/schemas/accounts.ts` (through contract PRs), `frontend/src/features/accounts/**` |
| **Not here** | Sign-up, sign-in, sign-out, sessions, the session list and admin reset links ([Identity](./07-identity.md), IAM-03 and IAM-09); platform roles ([Administration](./16-administration.md)) |
| **Design authority** | D-36 in [A§1.3](../../ARCHITECTURE.md#13-decision-register); [PLATFORM §3.3–§3.6](../../PLATFORM-ARCHITECTURE.md#33-authentication-flows); [CONTRACTS §12.5](../CONTRACTS.md#125-proposed-routes) |

## 2. Interfaces

**Provides**

| What | Contract | Used by |
|---|---|---|
| `email.queue({ userId, purpose, newEmail?, dedupeKey })`: a delivery intent queued as an `email` system job, which mints any token when it sends | CONTRACTS §12.6 | This module; later email notifications ([REQ-07](./19-requirements.md#req-07)) |
| Account routes: recovery, reset, verification, profile, password, email, export, deletion | CONTRACTS §12.5 | Account screens |
| `account_tokens` with single-use verification | CONTRACTS §12.4 | This module only |

**Consumes**

| What | From | Contract | Until it is on `main` |
|---|---|---|---|
| Users, sessions and their revocation, `E_LAST_OWNER` | [Identity](./07-identity.md) | CONTRACTS §11 | M1 entry criteria |
| `auth.*` settings, `features.passwordRecovery` | [Administration](./16-administration.md) | PLATFORM §13.4 | The code defaults of ADM-02 |
| The system job queue | [Jobs](./08-jobs.md) | CONTRACTS §12.6 | `EMAIL_TRANSPORT=file` sends synchronously in tests |

## 3. Working independently

- **ACC-01 lands first.** Its `file` transport writes each email to the git-ignored `.local/mail/` folder on `APP_ENV=local` only, never to the log. Every flow can therefore be built and tested before an SMTP provider is chosen (open decision OD-3).
- **Screens are built against the ACC-01 fixtures.** These are `account.*.json` and the token error cases.
- **Identity is not changed.** This module calls Identity's session revocation and last-owner check through the interfaces it already provides.

## 4. Slices

| Slice | Title | Assignee | Estimate | Due | Status | Was |
|---|---|---|---|---|---|---|
| [ACC-01](#acc-01) | Contracts and the email port | E4 | 1 h | M1 | proposed (M1) | — |
| [ACC-02](#acc-02) | Password recovery | E4 | 2 h | M1 | proposed (M1) | — |
| [ACC-03](#acc-03) | Profile, password change and email change | E4 | 2 h | M1 | proposed (M1) | — |
| [ACC-04](#acc-04) | Email verification | E4 | 1 h | M1 | proposed (M1) | — |
| [ACC-05](#acc-05) | Account deletion and data export | E1 | 2 h | M1 | proposed (M1) | — |
| [ACC-06](#acc-06) | Account screens | E2 | 2.5 h | M1 | proposed (M1) | — |
| [ACC-07](#acc-07) | Multi-factor authentication and personal access tokens | E4 | 4 h | — | later (M2+) | — |

## 5. Tests and thresholds

- **No account enumeration.** Recovery and verification responses and timings are the same for known and unknown emails.
- **Tokens.** They are single use, expire, and are stored only as SHA-256. A reset revokes every session.
- **Logs.** Passwords, tokens and email addresses are never logged in clear text (REPO §9 redaction).
- **Scenarios.** The AUTH group in [TEST-SCENARIOS](../TEST-SCENARIOS.md).

## 6. Reference

<a id="accounts-design"></a>
### Design (proposed for M1)

**Components.**

| Component | Responsibility |
|---|---|
| Email port | `EmailTransport` with two adapters. `file` writes each email to the git-ignored `.local/mail/` folder, is accepted only on `APP_ENV=local`, and makes the server refuse to start anywhere else. `smtp` uses `SMTP_URL` and `EMAIL_FROM`. Messages are sent by `email` system jobs (5 attempts with backoff), deduplicated by key. A job's payload is a delivery intent, never a token |
| Templates | Plain text with fixed wording. Links use `PUBLIC_BASE_URL`, with the token in the URL fragment so it never reaches a server log |
| Token service | Called by the `email` job at send time. Creates a 32-byte token (base64url) and stores its SHA-256 in `account_tokens` with purpose and expiry, measured from minting. A new token, including one minted by a retry, cancels unused tokens of the same purpose. Verifying a token marks it used in the same transaction as its effect |
| Recovery | Request (always `202`) → reset (password policy, new hash, every session revoked, audit event) |
| Profile and security | Name change; password change (needs the current password, revokes other sessions); email change (needs the password, a link to the new address and a notice to the old one) |
| Deletion and export | Deletion needs the password; it is refused while the user is the last owner of a workspace. It removes memberships, sessions and credentials and keeps a tombstone; authored content stays, shown as "Deleted user". Export returns the profile, memberships and authored comments as JSON |
| Screens | `/forgot-password`, `/reset-password`, `/verify-email`, Account → Profile, Security, Data |

**Data.** The new table is `account_tokens`. `users` gains `email_verified_at` and `deleted_at`, and its email and password become nullable for tombstones only (the `users_live` check). See [CONTRACTS §12.4](../CONTRACTS.md#124-proposed-tables).

**API.** The account routes in [CONTRACTS §12.5](../CONTRACTS.md#125-proposed-routes).

**Access and tenant isolation.** Account data is platform data, not tenant data, and each user reaches only their own. Token routes are public, rate-limited and reveal nothing. Deletion never removes a workspace's content.

**Configuration.**

- Settings: `auth.recovery`, `auth.requireEmailVerification`, `auth.passwordMinLength` and `features.passwordRecovery`.
- Environment: `EMAIL_TRANSPORT`, `SMTP_URL`, `EMAIL_FROM` and `PUBLIC_BASE_URL` (proposed; REPO §5).

**Errors and failure handling.**

- `400 E_TOKEN_INVALID`, `401 E_INVALID_CREDENTIALS`, `409 E_EMAIL_TAKEN`, `409 E_LAST_OWNER`, `422 E_WEAK_PASSWORD` and `429 E_RATE_LIMITED`.
- If SMTP is down, emails retry for about an hour and the request already returned `202`, so the user sees "check your email" either way. The admin job monitor shows failed emails.
- With no email transport configured (neither `smtp`, nor `file` on `local`), `auth.recovery` defaults to `admin_link`. In M1 only a platform administrator issues those links, after out-of-band verification ([PLATFORM §3.3](../../PLATFORM-ARCHITECTURE.md#33-authentication-flows)).

**Done when.** A user can recover, verify, change and delete their account without help, and no flow reveals whether an email is registered.

## 7. Slice specifications

<a id="acc-01"></a>
### ACC-01 · Contracts and the email port (1 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.**
  - A contract PR: account route schemas, token purposes, email template IDs and fixtures.
  - The `EmailTransport` port with the `file` and `smtp` adapters; `.local/` added to `.gitignore` and `.dockerignore`.
  - The `email` system queue: 5 attempts, backoff, dedupe key. The payload is a delivery intent; tokens are minted when the job sends.
  - A startup rule: `file` is accepted only on `APP_ENV=local`.
- **Tests.**
  - The startup refuses `file` on `preview`.
  - A failed SMTP send retries, then fails visibly.
  - The same dedupe key sends once.
  - Neither the queue table nor the log ever contains a raw token.
- **Acceptance.** Templates render from fixtures with every link built from `PUBLIC_BASE_URL`.

<a id="acc-02"></a>
### ACC-02 · Password recovery (2 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.**
  - Migration: `account_tokens`.
  - `POST /api/auth/recovery`: always `202`; rate limits per IP and per email. For an existing, live account with recovery `email`, it queues an email intent, and the job mints the token when it sends.
  - `POST /api/admin/users/:id/reset-link` for platform administrators (`admin_link` recovery): issued after out-of-band verification, shown once, audited. Workspace owners and admins cannot issue usable links.
  - `POST /api/auth/reset`: validate the token; apply the password policy; set the hash; mark the token used; revoke every session; write an audit event.
- **Tests.**
  - Known and unknown emails give the same response and similar timing.
  - Expired, used and unknown tokens → `400 E_TOKEN_INVALID`.
  - After a reset, old cookies get `401`.
  - The token never appears in logs.
- **Acceptance.** The AUTH recovery scenarios pass with the `file` transport.

<a id="acc-03"></a>
### ACC-03 · Profile, password change and email change (2 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.**
  - `PATCH /api/me` (name).
  - `POST /api/me/password`: needs the current password; revokes the other sessions; rotates the current one.
  - `POST /api/me/email` and `/confirm`: needs the password; a link to the new address and a notice to the old; the change is applied when the link is used.
- **Tests.** A wrong current password → `401`. An email already taken → `409` at request and at confirmation. The other sessions end after a password change.
- **Acceptance.** Users change name, password and email without an administrator.

<a id="acc-04"></a>
### ACC-04 · Email verification (1 h)

*Proposed for platform milestone M1 · assignee E4*

- **What.**
  - The verification token at sign-up when `auth.requireEmailVerification` is on, and `POST /api/me/email-verification` to resend it.
  - `POST /api/auth/verify-email`.
  - While unverified: a banner; inviting others → `403 E_EMAIL_NOT_VERIFIED`.
- **Tests.** With the setting off, nothing changes. With it on, the banner shows until verification and invitations are refused.
- **Acceptance.** Verification is optional and off by default.

<a id="acc-05"></a>
### ACC-05 · Account deletion and data export (2 h)

*Proposed for platform milestone M1 · assignee E1*

- **What.**
  - `DELETE /api/me`: needs the password; `409 E_LAST_OWNER` while the user is the sole owner of any workspace; removes memberships, sessions and credentials; tombstones the user (`deleted_at`, name "Deleted user", email and hash cleared).
  - `GET /api/me/export`: profile, memberships, authored comments.
- **Tests.**
  - Authored versions, comments and approvals still render, as "Deleted user".
  - The deleted email can register again.
  - The export contains only the caller's data.
- **Acceptance.** No workspace content is lost when a member deletes their account.

<a id="acc-06"></a>
### ACC-06 · Account screens (2.5 h)

*Proposed for platform milestone M1 · assignee E2*

- **What.**
  - Screens: forgot password, reset password, verify email, and Account (Profile, Security, Data and deletion).
  - Inline validation and plain messages; a link to the session list from IAM-09.
- **Tests.** End-to-end recovery with the `file` transport. Every form works with the keyboard alone and announces errors to screen readers.
- **Acceptance.** The flows in the [user guide](../../USER-GUIDE.md) work as written.

<a id="acc-07"></a>
### ACC-07 · Multi-factor authentication and personal access tokens (later, about 4 h)

*Later (M2+), not scheduled · assignee E4*

- Multi-factor authentication with TOTP and recovery codes.
- Personal access tokens for a programmatic API: opaque, hashed, scoped to one workspace, with expiry and revocation (D-36).
