// Dev helper: creates a confirmed booking (client1 + pro1) starting in 2 minutes. Prints the booking id.
// Session type: CHAT (default), VIDEO or VOICE, e.g. `npx tsx --env-file=.env scripts/dev-chat-booking.ts VIDEO`
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/index";
import { bookings, clients, professionals, sessions, users } from "../src/db/schema";
const [cu] = await db.select().from(users).where(eq(users.email, "client1@example.com"));
const [c] = await db.select().from(clients).where(eq(clients.userId, cu!.id));
const [pu] = await db.select().from(users).where(eq(users.email, "pro1@healconnect.et"));
const [p] = await db.select().from(professionals).where(eq(professionals.userId, pu!.id));
const sessionType = (process.argv[2] ?? "CHAT").toUpperCase() as "CHAT" | "VIDEO" | "VOICE";
if (!["CHAT", "VIDEO", "VOICE"].includes(sessionType))
  throw new Error("Session type must be CHAT, VIDEO or VOICE");
const startsAt = new Date(Date.now() + 2 * 60_000);
const [b] = await db
  .insert(bookings)
  .values({
    clientId: c!.id,
    professionalId: p!.id,
    sessionType,
    durationMinutes: 30,
    startsAt,
    endsAt: new Date(startsAt.getTime() + 30 * 60_000),
    status: "CONFIRMED",
    price: 450,
  })
  .returning();
await db.insert(sessions).values({ bookingId: b!.id, roomName: `hc-${b!.id}` });
// The e2e test reads the id from stdout
process.stdout.write(`${b!.id}\n`);
await pool.end();
