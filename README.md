# HealConnect

Mental health care platform for Ethiopia and the diaspora (SRS v2.0). Clients find verified professionals and
facilities, book and pay (Chapa), and meet by video, voice, chat, phone or in person. Available in Amharic,
Afaan Oromo and English.

| App    | Folder                           | What it is                                                                         |
| ------ | -------------------------------- | ---------------------------------------------------------------------------------- |
| API    | `apps/api`                       | Express + Drizzle ORM + PostgreSQL, Redis/BullMQ worker, Socket.IO, LiveKit tokens |
| Web    | `apps/web`                       | Client and professional site (React, Vite, Tailwind)                               |
| Admin  | `apps/admin`                     | Staff, call center, facility admin and sponsor console                             |
| Mobile | `apps/mobile`                    | Expo app for clients and professionals (PIN lock, discreet mode)                   |
| Shared | `packages/shared`, `packages/ui` | Types, Zod schemas, translations, API client, UI kit                               |

## Run it locally

### With Docker only (one command)

Needs Docker with Compose v2.24 or newer.

```bash
docker compose up --build            # or: pnpm docker:up
```

This builds the images, applies every migration in `apps/api/drizzle` that is not applied yet, seeds demo data
if the database is empty, and then starts everything: web at http://localhost:5173, admin at
http://localhost:5174, and the API (with the job worker) at http://localhost:4000. After code changes or a
`git pull`, run the same command again: new migrations are applied and your data is kept.

- Start over with an empty database: `docker compose down -v` (or `pnpm docker:reset`), then `up --build` again.
- Settings: if `apps/api/.env` exists, the containers use its values (provider keys, feature flags,
  `DATA_ENCRYPTION_KEY`). Database, Redis and URL settings are fixed in `docker-compose.yml`.
- No hot reload in this mode. For day-to-day frontend or API work, use the setup below.

### With hot reload (pnpm dev)

Needs Node 20+, pnpm 10 and Docker.

```bash
pnpm install
pnpm services:up                     # only PostgreSQL, Redis, MinIO, LiveKit
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
cp apps/admin/.env.example apps/admin/.env
pnpm db:migrate && pnpm db:seed
pnpm dev                             # API :4000, web :5173, admin :5174
pnpm --filter ./apps/api worker      # background jobs (reminders, holds, payouts) in another terminal
```

Seed logins (dev only, password `Passw0rd!`): `client1@example.com`, `pro1@healconnect.et`,
`admin@healconnect.et`, `agent@healconnect.et`, `facility@healconnect.et`, `sponsor@healconnect.et`.
In development, SMS codes are printed in the API log (mock SMS provider).

Mobile: `cd apps/mobile && npx expo start` (set `EXPO_PUBLIC_API_URL` to your machine's address).

## Checks

```bash
pnpm typecheck && pnpm lint && pnpm test   # unit + API integration tests (needs PostgreSQL and Redis)
pnpm e2e                                   # Playwright browser tests (needs the dev servers)
```

More in [docs/testing.md](docs/testing.md). CI runs on every push (`.github/workflows/ci.yml`).

## Deploy

AWS Cape Town (af-south-1) with Terraform in `infra/terraform`, deployed by `.github/workflows/deploy.yml`
(staging automatic, production after approval). See [docs/runbook.md](docs/runbook.md) and
[docs/cost-estimate.md](docs/cost-estimate.md). A single-server staging option is in `docker-compose.staging.yml`
(migrations run on each `up` before the API and worker start).

## Notes

- **ORM:** Drizzle was used instead of Prisma (the prompts mention Prisma). Migrations are in `apps/api/drizzle`.
- **Privacy:** notes, chat, documents and free-text health fields are encrypted in the database (AES-256-GCM).
  Back up `DATA_ENCRYPTION_KEY` safely; without it that data cannot be read. Details in
  [docs/security-audit.md](docs/security-audit.md).
- **Crisis button** is on every client page; crisis tickets go to the top of the call center queue.

## Before launch (open items)

1. **SMS provider:** only a mock exists. Production refuses to start with it. Add an adapter in
   `apps/api/src/providers/sms.ts` for your provider (for example Ethio telecom or Afro Message).
2. **Voice/phone provider** for call-center bridging and proxy numbers: same, only a mock (`providers/voice.ts`).
3. **Translations:** Amharic and Afaan Oromo text needs review by native speakers. The Amharic and Oromo PHQ-9 and
   GAD-7 versions are **not validated** translations; the app labels them as such. Use validated versions or
   hide them until reviewed by clinicians.
4. **Business decisions to confirm:**
   - Discount codes are paid by the platform (the professional still earns the full fee).
   - Sponsor money goes back to the sponsor on any cancellation.
   - Refund rules and payout timing (`apps/api/src/features/booking/policy.ts`).
5. **Legal:** privacy policy and terms text, data protection registration, and professional licensing checks
   with the relevant Ethiopian authorities.
6. **Not tested in this build environment:** real LiveKit calls, the k6 load test, Docker image builds and
   `terraform validate`. Run these on a normal machine before going live.
7. **Store release:** Apple and Google developer accounts, app icons and store listings for `apps/mobile`.
