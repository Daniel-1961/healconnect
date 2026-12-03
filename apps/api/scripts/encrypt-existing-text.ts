// One-time upgrade (Prompt 24): encrypt free-text columns saved before field encryption was added.
// Safe to run more than once: rows already starting with "v1:" are skipped.
//   npx tsx --env-file=.env scripts/encrypt-existing-text.ts
import { eq, isNotNull, not, like, and } from "drizzle-orm";
import { db, pool } from "../src/db/index";
import { bookings, familyMembers, sponsorshipApplications, supportMessages } from "../src/db/schema";
import { encrypt } from "../src/lib/crypto";

let total = 0;
async function run<T extends { id: string }>(
  name: string,
  rows: (T & { value: string | null })[],
  save: (id: string, cipher: string) => Promise<unknown>,
) {
  for (const r of rows) {
    if (!r.value) continue;
    await save(r.id, encrypt(r.value));
    total++;
  }
  process.stdout.write(`${name}: ${rows.length} rows encrypted\n`);
}

await run(
  "bookings.client_note",
  await db
    .select({ id: bookings.id, value: bookings.clientNote })
    .from(bookings)
    .where(and(isNotNull(bookings.clientNote), not(like(bookings.clientNote, "v1:%")))),
  (id, c) => db.update(bookings).set({ clientNote: c }).where(eq(bookings.id, id)),
);
await run(
  "support_messages.body",
  await db
    .select({ id: supportMessages.id, value: supportMessages.body })
    .from(supportMessages)
    .where(not(like(supportMessages.body, "v1:%"))),
  (id, c) => db.update(supportMessages).set({ body: c }).where(eq(supportMessages.id, id)),
);
await run(
  "family_members.notes",
  await db
    .select({ id: familyMembers.id, value: familyMembers.notes })
    .from(familyMembers)
    .where(and(isNotNull(familyMembers.notes), not(like(familyMembers.notes, "v1:%")))),
  (id, c) => db.update(familyMembers).set({ notes: c }).where(eq(familyMembers.id, id)),
);
await run(
  "sponsorship_applications.reason",
  await db
    .select({ id: sponsorshipApplications.id, value: sponsorshipApplications.reason })
    .from(sponsorshipApplications)
    .where(not(like(sponsorshipApplications.reason, "v1:%"))),
  (id, c) => db.update(sponsorshipApplications).set({ reason: c }).where(eq(sponsorshipApplications.id, id)),
);
process.stdout.write(`Done: ${total} values encrypted\n`);
await pool.end();
