# Testing (Prompt 23)

| Layer                                       | Tool                                | Count               | Where                                        |
| ------------------------------------------- | ----------------------------------- | ------------------- | -------------------------------------------- |
| Unit + API integration                      | Vitest + Supertest, real PostgreSQL | 145 tests, 18 files | `apps/api/test`, `apps/api/src/**/*.test.ts` |
| Shared (Ethiopian dates, i18n, self-checks) | Vitest                              | 16                  | `packages/shared/src`                        |
| Mobile (app lock rules)                     | Vitest                              | 3                   | `apps/mobile/src`                            |
| End-to-end                                  | Playwright (phone size, 360 px)     | 9                   | `e2e/tests`                                  |
| Load                                        | k6, 500 concurrent users            | script              | `tests/load/search-booking.js`               |

**API coverage:** 87.7% lines, 93.5% functions, 74.8% branches. CI fails below 75 / 75 / 65 / 75
(lines / functions / branches / statements). The `db/schema.ts` declarations and dev scripts are excluded.

## What is covered

- **Unit:** slot generation and Addis time, matching score, refund rules, payment status changes (SRS 12.5),
  self-check scoring, app lock rules, Ethiopian calendar.
- **Every route:** `test/route-matrix.test.ts` walks the Express router. Every non-public route must answer
  401 without a login, and client tokens must get 403 on admin, agent, facility and sponsor routes and must
  never reach professional routes. New routes are checked automatically.
- **Integration:** auth and 2FA, discovery, bookings and payments (webhooks, idempotency, late payments, refunds),
  contact access rules, sessions and encrypted chat, notifications, reviews, admin, support, call center and masked
  calls, documents and prescriptions, facilities, self-help, sponsored sessions and discount codes, and the real
  Chapa adapter (request format and webhook signatures, with the network replaced).
- **End-to-end:** sign up with OTP (nickname only), search and filter, get matched, book and pay (mock provider),
  cancel with full refund, leave a review, two-person session chat, professional applies and the admin sees the
  application.

## Bugs found and fixed

1. **Review button shown after rating** (found by e2e): clients could open the review form for a session they
   had already rated, and only got an error after writing. Bookings now include `reviewed`, and the button is hidden.
2. **Deleted profile photos still served** (found by the route matrix review): the public photo route now skips
   deleted photos.
3. **Payment adapter untested** (coverage report): the Chapa adapter had 47% line coverage. It is now tested for
   the request format, phone number format, verify mapping, discreet text and webhook signature checks
   (tampered, wrong secret, missing signature).
4. **Login limit blocked automated runs**: it is now configurable (`AUTH_RATE_LIMIT`, default 30 per 15 minutes).
   Production keeps the default.

## Not covered here

- Live video calls (needs a LiveKit server; token scope is tested), push delivery, reminders over real SMS.
  Reminder jobs are covered by integration tests.
- The k6 test was written but not run here (the k6 binary cannot be downloaded in this environment). Run it against
  staging before launch.

## How to run

```bash
pnpm --filter @healconnect/api test:coverage     # needs PostgreSQL (healconnect_test) and Redis
pnpm --filter @healconnect/shared test
pnpm --filter @healconnect/mobile test
pnpm e2e        # start API (DEV_TOOLS=true), web :5173, admin :5174 first; re-seeds the dev database
k6 run -e API=https://staging-api... tests/load/search-booking.js
```

CI (`.github/workflows/ci.yml`) runs all of this on every pull request, plus the Android bundle build.
`DEV_TOOLS` (reads mock SMS for OTP in e2e) is refused at startup in production.
