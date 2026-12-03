# Security and privacy audit (Prompt 24)

Scope: whole codebase against OWASP Top 10 (2021), SRS sections 5.1, 5.2 and 12.8, and Ethiopia's Personal
Data Protection Proclamation (2024). Method: code review with searches, plus automated tests that keep each fix in
place (`apps/api/test/security.test.ts`, `test/route-matrix.test.ts`, existing suites).

No critical findings. All findings below are fixed.

## Findings

| #   | Severity | Finding                                                                                                                                                        | Where                                                          | Fix                                                                                                                                                                                                  |
| --- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | High     | Free text that often holds health details was stored as plain text: the booking note to the professional and support chat messages (including crisis tickets). | `db/schema.ts` `bookings.client_note`, `support_messages.body` | AES-256-GCM field encryption (`lib/crypto.ts` `encryptText`/`decryptText`), decrypted only for the people allowed to read it. `scripts/encrypt-existing-text.ts` encrypts old rows (safe to re-run). |
| 2   | Medium   | Family member notes and sponsorship reasons stored as plain text.                                                                                              | `family_members.notes`, `sponsorship_applications.reason`      | Same encryption. Sponsors still see the reason text, never the client's identity.                                                                                                                    |
| 3   | Medium   | SMS pumping: OTP requests had a 1-minute wait but no hourly cap per phone (costly SMS abuse).                                                                  | `features/auth/auth.service.ts` `requestOtp`                   | At most 5 codes per phone per hour (429 `OTP_TOO_MANY`), on top of the per-IP limit.                                                                                                                 |
| 4   | Medium   | Production accepted 8-character JWT secrets and identical access/refresh secrets.                                                                              | `config.ts`                                                    | Startup fails in production unless both secrets have at least 32 characters and differ. `DEV_TOOLS` is also refused in production.                                                                   |
| 5   | Medium   | Data export was incomplete (no support messages, no sponsorship requests; booking notes would export as ciphertext).                                           | `features/account/me.routes.ts` `/me/export`                   | Export now includes them, decrypted. Internal staff notes are left out.                                                                                                                              |
| 6   | Low      | Deleted profile photos could still be served publicly.                                                                                                         | `features/discovery/discovery.routes.ts` `/photos/:id`         | Deleted photos are skipped.                                                                                                                                                                          |
| 7   | Low      | Log redaction did not list newer sensitive fields.                                                                                                             | `lib/logger.ts`                                                | Added `clientNote`, `reason`, `phone`, `accountNumber`, `items`.                                                                                                                                     |
| 8   | Low      | The booking note was collected but never shown to the professional, although the form says it is for them.                                                     | `booking.dto.ts`, pro bookings page                            | Shown to the professional and the client only; staff see `null`.                                                                                                                                     |

## Checked and in order

- **Access control (A01):** every route checked automatically for login and role (route matrix). Cross-account
  access test over bookings, sessions, chat, documents, support tickets and family members: all 404. Anonymity
  (nickname unless the client shares the real name) is tested for professionals, facilities and sponsors.
- **Crypto (A02):** AES-256-GCM for session notes, chat, voice notes, documents, prescriptions, payout accounts,
  TOTP secrets and the four fields above. `DATA_ENCRYPTION_KEY` is required in production. Passwords use bcrypt.
  Refresh tokens are stored hashed, rotate on use, and reuse revokes the family.
- **Injection (A03):** all queries go through Drizzle parameters. The only raw SQL is the dev seed (table names).
  Zod validates every request body and query.
- **XSS:** React escapes output. No `dangerouslySetInnerHTML` or `eval`. Self-help markdown is rendered to React
  elements only (no HTML), and links are limited to `http(s)` and site paths.
- **CSRF:** API actions use Bearer tokens. The refresh cookie is `httpOnly`, `Secure` in production and `SameSite=lax`.
- **Auth (A07):** mandatory TOTP for all staff, facility and sponsor accounts. Login rate limits per IP; OTP: 5 tries per
  code, 5-minute expiry, 5 codes per phone per hour.
- **Uploads:** 10 MB limit, magic-byte type check, EICAR/virus scan hook, random storage keys, encrypted files,
  signed links that expire after 5 minutes.
- **Payments:** provider webhooks verified with HMAC over the raw body; amounts and currency re-checked with the
  provider; idempotency key on every status change; tests for late, duplicate and tampered events.
- **Sessions:** LiveKit tokens are scoped to one room and one identity, expire at the end of the session window,
  and never grant recording or admin rights.
- **Logging and monitoring (A09):** no passwords, tokens, health or card data in logs (redaction plus review of every
  log call). 62 sensitive actions write to the audit log (document views, prescriptions, admin decisions, payouts,
  caller lookups, exports).
- **Misconfiguration (A05):** Helmet, CORS allow-list, no stack traces in error responses, dev helpers off by default.

## Personal Data Protection Proclamation (Ethiopia)

- **Consent:** recorded at sign-up (`consent_at`), including for call-center clients (agent reads the notice).
- **Minimization:** a nickname is enough; the real name is optional and hidden by default; no location tracking;
  the mobile app blocks contacts and fine location permissions.
- **Access and portability:** `/me/export` gives all personal data as JSON.
- **Deletion:** `DELETE /me` removes personal data and anonymizes what must be kept for accounting.
- **Discretion:** SMS, push and payment statement texts never mention mental health.

## Recommended before launch (outside the code)

- Confirm with Ethiopian legal counsel: registration with the data protection authority, retention periods for
  clinical notes and payments, and cross-border transfer rules for diaspora clients and international partners.
- External penetration test of staging.
- Security headers on the web front end (CSP, HSTS) are set at the CDN: see the deployment configuration.
- Rotate `DATA_ENCRYPTION_KEY` and JWT secrets using the runbook procedure.
