// Test helpers: reset DB, small reference seed, and factories.
import { sql } from "drizzle-orm";
import { authenticator } from "otplib";
import supertest from "supertest";
import { createApp } from "../src/app";
import { db } from "../src/db";
import * as s from "../src/db/schema";
import { encrypt } from "../src/lib/crypto";
import { signAccessToken } from "../src/lib/jwt";
import { hashPassword } from "../src/features/auth/auth.service";

export const app = createApp();
export const request = () => supertest(app);
export const PASSWORD = "Passw0rd!";
let passwordHash: string | null = null;
const pw = async () => (passwordHash ??= await hashPassword(PASSWORD));

export async function resetDb() {
  const tables = await db.execute<{ tablename: string }>(
    sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
  );
  const names = tables.rows.map((r) => `"${r.tablename}"`).join(", ");
  if (names) await db.execute(sql.raw(`TRUNCATE ${names} RESTART IDENTITY CASCADE`));
  await db.insert(s.languages).values([
    { code: "am", name: "Amharic", nativeName: "አማርኛ", uiSupported: true },
    { code: "om", name: "Afaan Oromo", nativeName: "Afaan Oromoo", uiSupported: true },
    { code: "en", name: "English", nativeName: "English", uiSupported: true },
  ]);
  await db.insert(s.specializations).values([
    { slug: "anxiety", nameEn: "Anxiety", nameAm: "ጭንቀት", nameOm: "Yaaddoo" },
    { slug: "depression", nameEn: "Depression", nameAm: "ድባቴ", nameOm: "Gadda" },
    { slug: "trauma", nameEn: "Trauma", nameAm: "የስሜት ቁስለት", nameOm: "Miidhaa" },
  ]);
  await db.insert(s.appSettings).values([
    { key: "platform_commission_percent", value: 15 },
    { key: "call_center_number", value: "+251900000000" },
    { key: "cancellation_policy", value: { fullRefundHours: 24, halfRefundHours: 4, maxReschedules: 2 } },
  ]);
  await db.insert(s.crisisLines).values([{ name: "Police", phone: "991", sortOrder: 1 }]);
}

let counter = 0;
const next = () => ++counter;

export async function createClient(opts: { timezone?: string; fullName?: string } = {}) {
  const n = next();
  const [user] = await db
    .insert(s.users)
    .values({
      role: "CLIENT",
      email: `c${n}@test.et`,
      phone: `+2519300${String(n).padStart(5, "0")}`,
      passwordHash: await pw(),
    })
    .returning();
  const [client] = await db
    .insert(s.clients)
    .values({
      userId: user!.id,
      nickname: `Nick${n}`,
      fullName: opts.fullName ?? `Real Name ${n}`,
      timezone: opts.timezone ?? "Africa/Addis_Ababa",
    })
    .returning();
  const token = signAccessToken({ sub: user!.id, role: "CLIENT", cid: client!.id });
  return { user: user!, client: client!, token, auth: `Bearer ${token}` };
}

export async function createProfessional(
  opts: {
    status?: (typeof s.professionalStatusEnum.enumValues)[number];
    type?: (typeof s.professionalTypeEnum.enumValues)[number];
    instantBooking?: boolean;
    allowContactUnlock?: boolean;
    freeFollowUpDays?: number;
    weekdays?: number[];
    hours?: [string, string];
    city?: string;
    languages?: string[];
    specs?: string[];
    acceptsAbroad?: boolean;
  } = {},
) {
  const n = next();
  const [user] = await db
    .insert(s.users)
    .values({
      role: "PROFESSIONAL",
      email: `p${n}@test.et`,
      phone: `+2519400${String(n).padStart(5, "0")}`,
      passwordHash: await pw(),
    })
    .returning();
  const [pro] = await db
    .insert(s.professionals)
    .values({
      userId: user!.id,
      slug: `pro-${n}`,
      fullName: `Pro Person ${n}`,
      type: opts.type ?? "CLINICAL_PSYCHOLOGIST",
      status: opts.status ?? "APPROVED",
      city: opts.city ?? "Addis Ababa",
      sessionTypes: ["VIDEO", "VOICE", "CHAT", "IN_PERSON"],
      instantBooking: opts.instantBooking ?? true,
      allowContactUnlock: opts.allowContactUnlock ?? false,
      freeFollowUpDays: opts.freeFollowUpDays ?? 0,
      acceptsAbroad: opts.acceptsAbroad ?? false,
      personalPhone: user!.phone,
      personalEmail: user!.email,
      clinicAddress: "Bole, Addis Ababa",
      clinicPhone: "+251116000001",
      fromPriceEtb: 800,
      fromPriceUsd: 20,
      ratingAvg: 4.5,
      ratingCount: 3,
    })
    .returning();
  await db.insert(s.consultationFees).values([
    { professionalId: pro!.id, sessionType: "VIDEO", durationMinutes: 50, priceEtb: 1000, priceUsd: 25 },
    { professionalId: pro!.id, sessionType: "VIDEO", durationMinutes: 30, priceEtb: 650, priceUsd: 15 },
    { professionalId: pro!.id, sessionType: "CHAT", durationMinutes: 50, priceEtb: 800, priceUsd: 20 },
    { professionalId: pro!.id, sessionType: "IN_PERSON", durationMinutes: 50, priceEtb: 1200, priceUsd: 30 },
  ]);
  const [start, end] = opts.hours ?? ["09:00", "17:00"];
  await db
    .insert(s.availability)
    .values(
      (opts.weekdays ?? [0, 1, 2, 3, 4, 5, 6]).map((weekday) => ({
        professionalId: pro!.id,
        weekday,
        startTime: start,
        endTime: end,
      })),
    );
  await db
    .insert(s.professionalLanguages)
    .values(
      (opts.languages ?? ["am", "en"]).map((languageCode) => ({ professionalId: pro!.id, languageCode })),
    );
  const specs = await db.select().from(s.specializations);
  const wanted = opts.specs ?? ["anxiety"];
  await db
    .insert(s.professionalSpecializations)
    .values(
      specs
        .filter((x) => wanted.includes(x.slug))
        .map((x) => ({ professionalId: pro!.id, specializationId: x.id })),
    );
  const token = signAccessToken({ sub: user!.id, role: "PROFESSIONAL", pid: pro!.id });
  return { user: user!, pro: pro!, token, auth: `Bearer ${token}` };
}

export async function createStaff(
  role: "ADMIN" | "SUPER_ADMIN" | "SUPPORT_AGENT" = "ADMIN",
  twoFactor = true,
) {
  const n = next();
  const secret = authenticator.generateSecret();
  const [user] = await db
    .insert(s.users)
    .values({
      role,
      email: `staff${n}@test.et`,
      passwordHash: await pw(),
      twoFactorEnabled: twoFactor,
      twoFactorSecretEncrypted: twoFactor ? encrypt(secret) : null,
    })
    .returning();
  let agentId: string | undefined;
  if (role === "SUPPORT_AGENT") {
    const [a] = await db
      .insert(s.supportAgents)
      .values({ userId: user!.id, displayName: `Agent ${n}` })
      .returning();
    agentId = a!.id;
  }
  const token = signAccessToken({ sub: user!.id, role, aid: agentId });
  return { user: user!, secret, agentId, token, auth: `Bearer ${token}` };
}

/** Next date (YYYY-MM-DD, Addis) at least `daysAhead` days from now. */
export function addisDate(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 86400_000 + 3 * 3600_000);
  return d.toISOString().slice(0, 10);
}
/** ISO instant for a given Addis date and local time. */
export function addisInstant(date: string, time: string): string {
  return new Date(`${date}T${time}:00+03:00`).toISOString();
}

/** Save a payout account (mock bank list: 855 telebirr, 656 CBE). */
export async function setPayoutAccount(
  auth: string,
  account: { bankCode?: string; accountName?: string; accountNumber?: string } = {},
  path = "/pro/payout-account",
) {
  await supertest(app)
    .put(path)
    .set("Authorization", auth)
    .send({ bankCode: "656", accountName: "X Y", accountNumber: "1000123456789", ...account })
    .expect(200);
}
