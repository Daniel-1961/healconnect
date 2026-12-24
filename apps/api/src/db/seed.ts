// Seed data: reference tables, 30 realistic Ethiopian professionals, 10 clients, sample bookings,
// staff accounts, a partner facility, crisis lines and settings. Safe to re-run (it clears first).
// Dev logins (password for all: Passw0rd!):
//   admin@healconnect.et (2FA off in seed so you can try it; turn on in profile)
//   agent@healconnect.et   facility@healconnect.et (Selam clinic admin)   sponsor@healconnect.et (demo NGO)   pro1@healconnect.et ... pro30@healconnect.et   client1@example.com ... client10@example.com
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import { db, pool } from "./index";
import * as s from "./schema";
import { seedOrganizations } from "./seed-organizations";

if (process.env.NODE_ENV === "production") throw new Error("Do not seed production");

const PASSWORD = "Passw0rd!";

const SPECIALIZATIONS = [
  ["anxiety", "Anxiety", "ጭንቀት", "Yaaddoo"],
  ["depression", "Depression", "ድባቴ", "Gadda"],
  ["stress", "Stress and burnout", "ውጥረት", "Dhiphina"],
  ["relationship", "Relationships and family", "ግንኙነት እና ቤተሰብ", "Hariiroo fi maatii"],
  ["trauma", "Trauma and PTSD", "የስሜት ቁስለት", "Miidhaa sammuu"],
  ["grief", "Grief and loss", "ሀዘን", "Gadda du'aa"],
  ["addiction", "Addiction and substance use", "ሱስ", "Sussii"],
  ["sleep", "Sleep problems", "የእንቅልፍ ችግር", "Rakkoo hirribaa"],
  ["child-adolescent", "Children and teenagers", "ልጆች እና ወጣቶች", "Daa'immanii fi dargaggoota"],
  ["bipolar", "Mood swings (bipolar)", "የስሜት መለዋወጥ", "Jijjiirama miiraa"],
  ["schizophrenia", "Psychosis care", "የአእምሮ መታወክ እንክብካቤ", "Kunuunsa sammuu"],
  ["ocd", "OCD", "አስገዳጅ ሀሳብ", "Yaada dirqisiisaa"],
  ["couples", "Couples counseling", "የጥንዶች ምክር", "Gorsa abbaa fi haadha manaa"],
  ["work", "Work and career", "ሥራ እና ሙያ", "Hojii fi ogummaa"],
] as const;

const TYPES = [
  [
    "PSYCHIATRIST",
    "Psychiatrist",
    "የሥነ-አእምሮ ሐኪም",
    "Ogeessa fayyaa sammuu",
    true,
    "Medical doctor. Can diagnose and prescribe medicine.",
  ],
  [
    "CLINICAL_PSYCHOLOGIST",
    "Clinical psychologist",
    "ክሊኒካል ሳይኮሎጂስት",
    "Saayikolojistii kilinikaa",
    false,
    "Assessment and talk therapy.",
  ],
  ["COUNSELOR", "Counselor / psychotherapist", "አማካሪ", "Gorsaa", false, "Talk therapy and support."],
  [
    "PSYCHIATRIC_NURSE",
    "Psychiatric nurse",
    "የሥነ-አእምሮ ነርስ",
    "Narsii fayyaa sammuu",
    false,
    "Follow-up care and support.",
  ],
  [
    "SOCIAL_WORKER",
    "Social worker",
    "ማኅበራዊ ሠራተኛ",
    "Hojjetaa hawaasaa",
    false,
    "Practical and family support.",
  ],
] as const;

// [fullName, gender, type, city, languages, specializations, years, title]
const PROS: [
  string,
  "FEMALE" | "MALE",
  (typeof TYPES)[number][0],
  string,
  string[],
  string[],
  number,
  string | null,
][] = [
  [
    "Selamawit Tesfaye",
    "FEMALE",
    "PSYCHIATRIST",
    "Addis Ababa",
    ["am", "en"],
    ["depression", "anxiety", "bipolar"],
    12,
    "Dr.",
  ],
  [
    "Dawit Bekele",
    "MALE",
    "PSYCHIATRIST",
    "Addis Ababa",
    ["am", "en", "om"],
    ["schizophrenia", "bipolar", "addiction"],
    15,
    "Dr.",
  ],
  [
    "Hanna Girma",
    "FEMALE",
    "CLINICAL_PSYCHOLOGIST",
    "Addis Ababa",
    ["am", "en"],
    ["anxiety", "trauma", "ocd"],
    8,
    null,
  ],
  [
    "Abebe Alemu",
    "MALE",
    "COUNSELOR",
    "Addis Ababa",
    ["am"],
    ["relationship", "couples", "stress"],
    10,
    null,
  ],
  [
    "Tigist Haile",
    "FEMALE",
    "COUNSELOR",
    "Addis Ababa",
    ["am", "en"],
    ["grief", "depression", "stress"],
    6,
    null,
  ],
  [
    "Chaltu Abdisa",
    "FEMALE",
    "CLINICAL_PSYCHOLOGIST",
    "Adama",
    ["om", "am", "en"],
    ["anxiety", "child-adolescent"],
    7,
    null,
  ],
  [
    "Gemechu Tolosa",
    "MALE",
    "PSYCHIATRIST",
    "Adama",
    ["om", "am"],
    ["depression", "schizophrenia"],
    9,
    "Dr.",
  ],
  [
    "Meron Assefa",
    "FEMALE",
    "PSYCHIATRIC_NURSE",
    "Addis Ababa",
    ["am", "en"],
    ["depression", "sleep"],
    5,
    null,
  ],
  [
    "Yonas Tadesse",
    "MALE",
    "CLINICAL_PSYCHOLOGIST",
    "Bahir Dar",
    ["am", "en"],
    ["trauma", "anxiety", "sleep"],
    11,
    null,
  ],
  [
    "Liya Mekonnen",
    "FEMALE",
    "COUNSELOR",
    "Addis Ababa",
    ["am", "en"],
    ["work", "stress", "anxiety"],
    4,
    null,
  ],
  ["Biruk Wolde", "MALE", "COUNSELOR", "Hawassa", ["am"], ["addiction", "relationship"], 8, null],
  [
    "Ayantu Gudeta",
    "FEMALE",
    "SOCIAL_WORKER",
    "Jimma",
    ["om", "am"],
    ["grief", "relationship", "child-adolescent"],
    6,
    null,
  ],
  [
    "Samuel Getachew",
    "MALE",
    "PSYCHIATRIST",
    "Hawassa",
    ["am", "en"],
    ["anxiety", "depression", "ocd"],
    13,
    "Dr.",
  ],
  [
    "Rahel Desta",
    "FEMALE",
    "CLINICAL_PSYCHOLOGIST",
    "Mekelle",
    ["ti", "am", "en"],
    ["trauma", "grief"],
    9,
    null,
  ],
  ["Fitsum Kebede", "MALE", "COUNSELOR", "Addis Ababa", ["am", "en"], ["couples", "relationship"], 7, null],
  [
    "Bontu Fikadu",
    "FEMALE",
    "COUNSELOR",
    "Bishoftu",
    ["om", "am", "en"],
    ["anxiety", "stress", "work"],
    3,
    null,
  ],
  ["Henok Mulugeta", "MALE", "PSYCHIATRIC_NURSE", "Gondar", ["am"], ["schizophrenia", "bipolar"], 10, null],
  [
    "Eden Solomon",
    "FEMALE",
    "CLINICAL_PSYCHOLOGIST",
    "Addis Ababa",
    ["am", "en"],
    ["child-adolescent", "anxiety", "ocd"],
    6,
    null,
  ],
  ["Kebede Lemma", "MALE", "SOCIAL_WORKER", "Dessie", ["am"], ["addiction", "grief"], 12, null],
  [
    "Sara Yohannes",
    "FEMALE",
    "PSYCHIATRIST",
    "Addis Ababa",
    ["am", "en"],
    ["sleep", "anxiety", "depression"],
    7,
    "Dr.",
  ],
  ["Lemma Dinka", "MALE", "COUNSELOR", "Adama", ["om", "am"], ["relationship", "stress"], 5, null],
  [
    "Mahlet Berhanu",
    "FEMALE",
    "COUNSELOR",
    "Addis Ababa",
    ["am", "en"],
    ["trauma", "grief", "depression"],
    9,
    null,
  ],
  [
    "Abdi Mohammed",
    "MALE",
    "CLINICAL_PSYCHOLOGIST",
    "Dire Dawa",
    ["so", "am", "om", "en"],
    ["anxiety", "addiction"],
    8,
    null,
  ],
  ["Kidist Ayele", "FEMALE", "PSYCHIATRIC_NURSE", "Bahir Dar", ["am"], ["depression", "sleep"], 4, null],
  [
    "Tesfaye Negash",
    "MALE",
    "PSYCHIATRIST",
    "Gondar",
    ["am", "en"],
    ["schizophrenia", "addiction", "bipolar"],
    18,
    "Dr.",
  ],
  ["Hiwot Alemayehu", "FEMALE", "COUNSELOR", "Arba Minch", ["am"], ["stress", "relationship"], 5, null],
  [
    "Obsa Tamiru",
    "MALE",
    "COUNSELOR",
    "Jimma",
    ["om", "am", "en"],
    ["work", "anxiety", "depression"],
    6,
    null,
  ],
  [
    "Bethlehem Worku",
    "FEMALE",
    "CLINICAL_PSYCHOLOGIST",
    "Addis Ababa",
    ["am", "en"],
    ["couples", "relationship", "trauma"],
    10,
    null,
  ],
  ["Nahom Fisseha", "MALE", "SOCIAL_WORKER", "Mekelle", ["ti", "am"], ["grief", "child-adolescent"], 7, null],
  [
    "Genet Shiferaw",
    "FEMALE",
    "COUNSELOR",
    "Harar",
    ["am", "om", "so"],
    ["anxiety", "grief", "sleep"],
    8,
    null,
  ],
];

const UNIVERSITIES = [
  "Addis Ababa University",
  "Jimma University",
  "University of Gondar",
  "Haramaya University",
  "Bahir Dar University",
  "Hawassa University",
  "Mekelle University",
];

const CLIENTS: [string, string | null, boolean, string, string][] = [
  ["Sunrise", null, true, "Addis Ababa", "Africa/Addis_Ababa"],
  ["Meki", "Mekdes Alemu", false, "Addis Ababa", "Africa/Addis_Ababa"],
  ["Calm River", null, true, "Adama", "Africa/Addis_Ababa"],
  ["Abel", "Abel Tsegaye", false, "Bahir Dar", "Africa/Addis_Ababa"],
  ["Hope", null, true, "Hawassa", "Africa/Addis_Ababa"],
  ["Lensa", "Lensa Bekele", false, "Jimma", "Africa/Addis_Ababa"],
  ["Blue Sky", null, true, "Washington DC", "America/New_York"],
  ["Ruth", "Ruth Getahun", false, "London", "Europe/London"],
  ["Quiet Morning", null, true, "Addis Ababa", "Africa/Addis_Ababa"],
  ["Nati", "Natnael Mesfin", false, "Mekelle", "Africa/Addis_Ababa"],
];

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

// Deterministic pseudo-random so the seed is the same every time.
let seedState = 42;
const rand = () => ((seedState = (seedState * 16807) % 2147483647) - 1) / 2147483646;
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)] as T;

async function clear() {
  const tables = await db.execute<{ tablename: string }>(
    sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
  );
  const names = tables.rows.map((r) => `"${r.tablename}"`).join(", ");
  if (names) await db.execute(sql.raw(`TRUNCATE ${names} RESTART IDENTITY CASCADE`));
}

async function main() {
  await clear();
  const passwordHash = await bcrypt.hash(PASSWORD, 10);

  // ---- Reference data ----
  await db.insert(s.languages).values([
    { code: "am", name: "Amharic", nativeName: "አማርኛ", uiSupported: true },
    { code: "om", name: "Afaan Oromo", nativeName: "Afaan Oromoo", uiSupported: true },
    { code: "en", name: "English", nativeName: "English", uiSupported: true },
    { code: "ti", name: "Tigrinya", nativeName: "ትግርኛ", uiSupported: false },
    { code: "so", name: "Somali", nativeName: "Soomaali", uiSupported: false },
  ]);

  await db.insert(s.professionalTypes).values(
    TYPES.map(([type, nameEn, nameAm, nameOm, canPrescribe, description], i) => ({
      type,
      nameEn,
      nameAm,
      nameOm,
      canPrescribe,
      description,
      sortOrder: i,
    })),
  );

  const specRows = await db
    .insert(s.specializations)
    .values(
      SPECIALIZATIONS.map(([slug, nameEn, nameAm, nameOm], i) => ({
        slug,
        nameEn,
        nameAm,
        nameOm,
        sortOrder: i,
      })),
    )
    .returning();
  const specBySlug = new Map(specRows.map((r) => [r.slug, r.id]));

  await db.insert(s.paymentProviders).values([
    { code: "CHAPA", name: "Chapa", supportsUsd: true },
    { code: "ARIFPAY", name: "ArifPay", isActive: false },
    { code: "MOCK", name: "Test payments (dev only)", supportsUsd: true },
    { code: "SPONSOR", name: "Sponsored" },
    { code: "FREE", name: "Free follow-up" },
  ]);
  await db.insert(s.paymentMethods).values([
    { code: "TELEBIRR", name: "telebirr", providerCode: "CHAPA", currencies: ["ETB"] },
    { code: "CBE_BIRR", name: "CBE Birr", providerCode: "CHAPA", currencies: ["ETB"] },
    { code: "CARD", name: "Debit or credit card", providerCode: "CHAPA", currencies: ["ETB", "USD"] },
    { code: "BANK_TRANSFER", name: "Bank transfer", providerCode: "CHAPA", currencies: ["ETB"] },
  ]);

  // Crisis lines (FR-25). Admin-editable. Numbers checked Dec 2026 (police 991, Red Cross ambulance 907, fire 939).
  // SRS 9 open decision: add the crisis referral partner (e.g. a psychiatric hospital) before launch.
  await db.insert(s.crisisLines).values([
    {
      name: "Police",
      phone: "991",
      description: "If you or someone is in danger right now",
      available: "24/7",
      sortOrder: 1,
    },
    {
      name: "Ambulance (Red Cross)",
      phone: "907",
      description: "Medical emergency",
      available: "24/7",
      sortOrder: 2,
    },
    {
      name: "HealConnect support",
      phone: "+251900000000",
      description:
        "Talk to our team. We help you find care quickly. (Replace with the real call center number.)",
      available: "24/7",
      sortOrder: 3,
    },
  ]);

  await db.insert(s.appSettings).values([
    { key: "platform_commission_percent", value: 15 },
    { key: "call_center_number", value: "+251900000000" },
    { key: "cancellation_policy", value: { fullRefundHours: 24, halfRefundHours: 4, maxReschedules: 2 } },
    {
      key: "matching_weights",
      value: {
        specialization: 35,
        language: 20,
        budget: 15,
        sessionType: 10,
        city: 5,
        availability: 10,
        rating: 5,
      },
    },
  ]);

  // ---- Staff ----
  const [admin] = await db
    .insert(s.users)
    .values({ role: "SUPER_ADMIN", email: "admin@healconnect.et", passwordHash, language: "en" })
    .returning();
  const [agentUser] = await db
    .insert(s.users)
    .values({ role: "SUPPORT_AGENT", email: "agent@healconnect.et", passwordHash, language: "am" })
    .returning();
  await db
    .insert(s.supportAgents)
    .values({ userId: agentUser!.id, displayName: "Marta (Support)", languages: ["am", "om", "en"] });

  // ---- Partner facility ----
  const [facility] = await db
    .insert(s.partnerFacilities)
    .values({
      slug: "selam-mental-health-clinic",
      name: "Selam Mental Health Clinic",
      address: "Bole Road, near Edna Mall, Addis Ababa",
      city: "Addis Ababa",
      latitude: 8.9966,
      longitude: 38.7865,
      phone: "+251116000000",
      services: ["Outpatient (OPD)", "Psychiatry", "Counseling", "Video follow-up"],
      openingHours: {
        mon: "08:30-17:30",
        tue: "08:30-17:30",
        wed: "08:30-17:30",
        thu: "08:30-17:30",
        fri: "08:30-17:30",
        sat: "09:00-13:00",
      },
      offersVideoFollowUp: true,
    })
    .returning();
  const [facilityUser] = await db
    .insert(s.users)
    .values({ role: "FACILITY_ADMIN", email: "facility@healconnect.et", passwordHash })
    .returning();
  await db.insert(s.facilityAdmins).values({ userId: facilityUser!.id, facilityId: facility!.id });
  // International partner for second opinions (FR-23). Fictional, for development only.
  const [intlFacility] = await db
    .insert(s.partnerFacilities)
    .values({
      slug: "lakeside-international-hospital",
      name: "Lakeside International Hospital (demo)",
      address: "Upper Hill, Nairobi",
      city: "Nairobi",
      phone: "+254200000000",
      services: ["Psychiatry second opinion", "Child and adolescent psychiatry"],
      isInternational: true,
    })
    .returning();

  // ---- Professionals ----
  const proIds: string[] = [];
  const proUserIds: string[] = [];
  for (const [i, [fullName, gender, type, city, langs, specs, years, title]] of PROS.entries()) {
    const n = i + 1;
    const [u] = await db
      .insert(s.users)
      .values({
        role: "PROFESSIONAL",
        email: `pro${n}@healconnect.et`,
        phone: `+2519110000${String(n).padStart(2, "0")}`,
        passwordHash,
        language: langs[0] === "om" ? "om" : langs[0] === "en" ? "en" : "am",
      })
      .returning();
    proUserIds.push(u!.id);

    const isPsych = type === "PSYCHIATRIST";
    const base = isPsych
      ? 1200
      : type === "CLINICAL_PSYCHOLOGIST"
        ? 900
        : type === "PSYCHIATRIC_NURSE"
          ? 500
          : 600;
    const priceEtb = base + Math.round(rand() * 6) * 100;
    const priceUsd = Math.max(15, Math.round(priceEtb / 45 / 5) * 5); // diaspora pricing in whole USD
    const sessionTypes: (typeof s.sessionTypeEnum.enumValues)[number][] = ["VIDEO", "VOICE", "CHAT"];
    if (rand() > 0.4) sessionTypes.push("IN_PERSON");
    if (rand() > 0.6) sessionTypes.push("PHONE");
    // Three accounts stay pending so the admin verification queue has work
    const status = n === 28 || n === 29 ? "PENDING_REVIEW" : n === 30 ? "NEEDS_INFO" : "APPROVED";
    const ratingCount = status === "APPROVED" ? Math.floor(rand() * 40) : 0;

    const [p] = await db
      .insert(s.professionals)
      .values({
        userId: u!.id,
        slug: `${slugify(fullName)}-${n}`,
        fullName,
        title,
        gender,
        city,
        type,
        status,
        bio: `I have worked for ${years} years helping people with ${specs
          .map((x) => SPECIALIZATIONS.find((sp) => sp[0] === x)?.[1])
          .join(", ")}. I listen without judgment and we go at your pace. Sessions in ${langs
          .map((l) => ({ am: "Amharic", om: "Afaan Oromo", en: "English", ti: "Tigrinya", so: "Somali" })[l])
          .join(", ")}.`,
        yearsExperience: years,
        sessionTypes,
        freeFollowUpDays: rand() > 0.5 ? 7 : 0,
        allowContactUnlock: rand() > 0.7,
        acceptsAbroad: langs.includes("en") && rand() > 0.3,
        instantBooking: rand() > 0.25,
        personalPhone: u!.phone,
        personalEmail: u!.email,
        clinicAddress: sessionTypes.includes("IN_PERSON")
          ? `${pick(["Bole", "Kazanchis", "Piassa", "CMC", "Sarbet", "Megenagna"])} area, ${city}`
          : null,
        clinicPhone: sessionTypes.includes("IN_PERSON")
          ? `+25111${String(5000000 + n * 137).slice(0, 7)}`
          : null,
        ratingAvg: ratingCount ? Math.round((3.8 + rand() * 1.2) * 10) / 10 : 0,
        ratingCount,
        fromPriceEtb: priceEtb,
        fromPriceUsd: priceUsd,
        onboardingStep: status === "APPROVED" ? 99 : 8,
        submittedAt: new Date(Date.now() - (30 - n) * 86400000),
        approvedAt: status === "APPROVED" ? new Date(Date.now() - (29 - n) * 86400000) : null,
        rejectionReason: status === "NEEDS_INFO" ? "Please upload a clearer photo of your license." : null,
      })
      .returning();
    proIds.push(p!.id);

    await db
      .insert(s.professionalLanguages)
      .values(langs.map((code) => ({ professionalId: p!.id, languageCode: code })));
    await db
      .insert(s.professionalSpecializations)
      .values(specs.map((slug) => ({ professionalId: p!.id, specializationId: specBySlug.get(slug)! })));
    await db.insert(s.qualifications).values({
      professionalId: p!.id,
      degree: isPsych
        ? "MD, Specialty in Psychiatry"
        : type === "CLINICAL_PSYCHOLOGIST"
          ? "MSc Clinical Psychology"
          : type === "PSYCHIATRIC_NURSE"
            ? "BSc Psychiatric Nursing"
            : type === "SOCIAL_WORKER"
              ? "MSW Social Work"
              : "MA Counseling Psychology",
      institution: pick(UNIVERSITIES),
      year: 2026 - years - 1,
    });
    await db.insert(s.licenses).values({
      professionalId: p!.id,
      number: `EFDA-MH-${10000 + n * 37}`,
      issuedBy: "Ethiopian Food and Drug Authority / Ministry of Health",
      expiresAt: "2028-12-31",
      verifiedAt: status === "APPROVED" ? new Date() : null,
    });

    // Fees per session type and duration (FR-05)
    const fees = sessionTypes.flatMap((st) => {
      const mult = st === "CHAT" ? 0.7 : st === "VOICE" || st === "PHONE" ? 0.85 : 1;
      return [50, 30].map((dur) => {
        const etb = Math.round((priceEtb * mult * (dur === 30 ? 0.65 : 1)) / 50) * 50;
        return {
          professionalId: p!.id,
          sessionType: st,
          durationMinutes: dur,
          priceEtb: etb,
          priceUsd: Math.max(10, Math.round(etb / 45)),
        };
      });
    });
    await db.insert(s.consultationFees).values(fees);
    const minEtb = Math.min(...fees.map((f) => f.priceEtb));
    const minUsd = Math.min(...fees.map((f) => f.priceUsd));
    await db
      .update(s.professionals)
      .set({ fromPriceEtb: minEtb, fromPriceUsd: minUsd })
      .where(sql`id = ${p!.id}`);

    if (n % 4 === 0) {
      await db.insert(s.consultationPackages).values({
        professionalId: p!.id,
        name: "4 video sessions",
        sessionCount: 4,
        sessionType: "VIDEO",
        durationMinutes: 50,
        priceEtb: Math.round((priceEtb * 4 * 0.85) / 50) * 50,
        priceUsd: Math.round(priceUsd * 4 * 0.85),
      });
    }

    // Weekly hours (Addis time). Most work weekdays; some include Saturday.
    const days = rand() > 0.5 ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
    const evening = rand() > 0.6; // some offer evenings for working clients and diaspora
    await db.insert(s.availability).values(
      days.flatMap((weekday) =>
        weekday === 6
          ? [{ professionalId: p!.id, weekday, startTime: "09:00", endTime: "13:00" }]
          : [
              { professionalId: p!.id, weekday, startTime: "09:00", endTime: "12:00" },
              {
                professionalId: p!.id,
                weekday,
                startTime: evening ? "16:00" : "14:00",
                endTime: evening ? "20:00" : "17:00",
              },
            ],
      ),
    );

    if (n <= 3 || (city === "Addis Ababa" && n % 5 === 0)) {
      await db.insert(s.facilityProfessionals).values({ facilityId: facility!.id, professionalId: p!.id });
      // OPD mornings at the clinic on Tuesday and Thursday
      await db.insert(s.opdSchedules).values(
        [2, 4].map((weekday) => ({
          facilityId: facility!.id,
          professionalId: p!.id,
          weekday,
          startTime: "09:00",
          endTime: "12:00",
        })),
      );
    }
    if (n === 4 || n === 8)
      await db
        .insert(s.facilityProfessionals)
        .values({ facilityId: intlFacility!.id, professionalId: p!.id });
    await db.insert(s.verificationRecords).values({ professionalId: p!.id, decision: "SUBMITTED" });
    if (status === "APPROVED") {
      await db
        .insert(s.verificationRecords)
        .values({ professionalId: p!.id, actorUserId: admin!.id, decision: "APPROVED" });
    }
  }

  // ---- Clients ----
  const clientIds: string[] = [];
  for (const [i, [nickname, fullName, isAnonymous, city, timezone]] of CLIENTS.entries()) {
    const n = i + 1;
    const abroad = timezone !== "Africa/Addis_Ababa";
    const [u] = await db
      .insert(s.users)
      .values({
        role: "CLIENT",
        email: `client${n}@example.com`,
        phone: abroad
          ? n === 7
            ? "+12025550107"
            : "+447700900108"
          : `+2519220000${String(n).padStart(2, "0")}`,
        passwordHash,
        language: n % 3 === 0 ? "om" : n % 2 === 0 ? "en" : "am",
      })
      .returning();
    const [c] = await db
      .insert(s.clients)
      .values({
        userId: u!.id,
        nickname,
        fullName,
        isAnonymous,
        city,
        timezone,
        country: abroad ? (n === 7 ? "US" : "GB") : "ET",
        consentAt: new Date(),
      })
      .returning();
    clientIds.push(c!.id);
    await db.insert(s.notificationPreferences).values({ userId: u!.id });
  }
  await db
    .insert(s.familyMembers)
    .values({ clientId: clientIds[1]!, name: "Mom", relationship: "PARENT", birthYear: 1962 });

  // ---- Sample bookings: past completed + upcoming confirmed (plus 1 demo session 20 min from now) ----
  const now = Date.now();
  const hour = 3600000;
  const sample: {
    c: number;
    p: number;
    offsetH: number;
    status: "COMPLETED" | "CONFIRMED";
    exactOffsetMin?: number;
  }[] = [
    { c: 0, p: 0, offsetH: -24 * 7, status: "COMPLETED" },
    { c: 0, p: 0, offsetH: 24 * 2 + 3, status: "CONFIRMED" },
    { c: 1, p: 2, offsetH: -24 * 3, status: "COMPLETED" },
    { c: 2, p: 5, offsetH: 24 + 5, status: "CONFIRMED" },
    { c: 6, p: 9, offsetH: 24 * 3 + 2, status: "CONFIRMED" },
    { c: 3, p: 8, offsetH: -24 * 10, status: "COMPLETED" },
    { c: 0, p: 2, offsetH: 0, exactOffsetMin: 20, status: "CONFIRMED" },
  ];
  for (const b of sample) {
    // Align sample dates to 10:00 Addis (07:00 UTC), unless an exact demo offset is given
    const d =
      b.exactOffsetMin != null ? new Date(now + b.exactOffsetMin * 60_000) : new Date(now + b.offsetH * hour);
    if (b.exactOffsetMin == null) d.setUTCHours(7, 0, 0, 0);
    const proId = proIds[b.p]!;
    const [fee] = await db
      .select()
      .from(s.consultationFees)
      .where(sql`professional_id = ${proId} AND session_type = 'VIDEO' AND duration_minutes = 50`);
    const abroad = b.c === 6;
    const [booking] = await db
      .insert(s.bookings)
      .values({
        clientId: clientIds[b.c]!,
        professionalId: proId,
        sessionType: "VIDEO",
        durationMinutes: 50,
        startsAt: d,
        endsAt: new Date(d.getTime() + 50 * 60000),
        status: b.status,
        price: abroad ? fee!.priceUsd : fee!.priceEtb,
        currency: abroad ? "USD" : "ETB",
        confirmedAt: new Date(d.getTime() - 48 * hour),
        completedAt: b.status === "COMPLETED" ? new Date(d.getTime() + 50 * 60000) : null,
        clientTimezone: abroad ? "America/New_York" : "Africa/Addis_Ababa",
      })
      .returning();
    if (b.status === "CONFIRMED") {
      await db.insert(s.timeSlots).values({
        professionalId: proId,
        startsAt: booking!.startsAt,
        endsAt: booking!.endsAt,
        bookingId: booking!.id,
      });
    }
    const [pay] = await db
      .insert(s.paymentTransactions)
      .values({
        reference: `HC-SEED-${booking!.id.slice(0, 8)}`,
        clientId: clientIds[b.c]!,
        bookingId: booking!.id,
        amount: booking!.price,
        currency: booking!.currency,
        status: "SUCCESSFUL",
        providerCode: "MOCK",
        methodCode: abroad ? "card" : "telebirr",
        verifiedAt: booking!.confirmedAt,
      })
      .returning();
    await db
      .insert(s.transactionLogs)
      .values({ paymentId: pay!.id, event: "seed", toStatus: "SUCCESSFUL", source: "SYSTEM" });
    const [sess] = await db
      .insert(s.sessions)
      .values({
        bookingId: booking!.id,
        roomName: `hc-${booking!.id}`,
        status: b.status === "COMPLETED" ? "ENDED" : "SCHEDULED",
        startedAt: b.status === "COMPLETED" ? d : null,
        endedAt: b.status === "COMPLETED" ? booking!.endsAt : null,
      })
      .returning();
    if (b.status === "COMPLETED") {
      const share = Math.round(booking!.price * 0.85);
      await db.insert(s.earningEntries).values({
        professionalId: proId,
        bookingId: booking!.id,
        type: "SESSION_EARNING",
        amount: share,
        currency: booking!.currency,
        description: "Session earning",
      });
      if (b.c !== 3) {
        await db.insert(s.reviews).values({
          sessionId: sess!.id,
          clientId: clientIds[b.c]!,
          professionalId: proId,
          rating: 5,
          text:
            b.c === 0
              ? "She listened and I felt understood. I feel lighter."
              : "Very kind and on time. Explained everything simply.",
          tags: ["good_listener", "made_me_feel_safe"],
          status: "APPROVED",
        });
      }
    }
  }

  // Self-help article sample (FR-27)
  const group = crypto.randomUUID();
  await db.insert(s.contentArticles).values([
    {
      translationGroup: group,
      locale: "en",
      slug: "box-breathing",
      title: "A 2-minute breathing exercise for stressful moments",
      summary: "A simple way to calm your body when you feel tense.",
      body: "Sit comfortably.\n\n1. Breathe in through your nose for 4 seconds.\n2. Hold for 4 seconds.\n3. Breathe out slowly for 4 seconds.\n4. Hold for 4 seconds.\n\nRepeat 4 times. It is normal if your mind wanders. Gently come back to your breath.",
      category: "stress",
      readingMinutes: 2,
      reviewedByProfessionalId: proIds[2],
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
    {
      translationGroup: group,
      locale: "am",
      slug: "box-breathing",
      title: "ለጭንቀት ጊዜ የ2 ደቂቃ የአተነፋፈስ ልምምድ",
      summary: "ሰውነትዎ ሲወጠር ለማረጋጋት ቀላል መንገድ።",
      body: "በምቾት ይቀመጡ።\n\n1. በአፍንጫዎ ለ4 ሰከንድ ወደ ውስጥ ይተንፍሱ።\n2. ለ4 ሰከንድ ይያዙ።\n3. ቀስ ብለው ለ4 ሰከንድ ወደ ውጭ ይተንፍሱ።\n4. ለ4 ሰከንድ ይያዙ።\n\n4 ጊዜ ይድገሙ።",
      category: "stress",
      readingMinutes: 2,
      reviewedByProfessionalId: proIds[2],
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
  ]);

  // ---- Sponsored sessions and discount codes (Prompt 20). Demo data only. ----
  const [sponsorUser] = await db
    .insert(s.users)
    .values({ role: "SPONSOR", email: "sponsor@healconnect.et", passwordHash })
    .returning();
  const [sponsor] = await db
    .insert(s.sponsors)
    .values({
      name: "Tesfa Youth Foundation (demo)",
      kind: "NGO",
      contactEmail: "programs@tesfa.example",
      balanceEtb: 20000,
      userId: sponsorUser!.id,
    })
    .returning();
  await db
    .insert(s.sponsorLedger)
    .values({ sponsorId: sponsor!.id, amountEtb: 20000, kind: "TOP_UP", note: "Demo opening balance" });
  const [program] = await db
    .insert(s.sponsorPrograms)
    .values({
      sponsorId: sponsor!.id,
      name: "Free counseling for university students",
      description: "Up to 4 free sessions for students who cannot pay.",
      eligibility: "Students at an Ethiopian university",
      maxSessionsPerClient: 4,
      subsidyPercent: 100,
    })
    .returning();
  await db
    .insert(s.sponsorProgramProfessionals)
    .values(proIds.slice(0, 6).map((professionalId) => ({ programId: program!.id, professionalId })));
  await db.insert(s.sponsorshipApplications).values([
    {
      programId: program!.id,
      clientId: clientIds[0]!,
      reason: "I am a second-year student and cannot afford sessions right now.",
      status: "APPROVED",
      decidedAt: new Date(),
    },
    {
      programId: program!.id,
      clientId: clientIds[2]!,
      reason: "Final year student, exam stress and no income.",
      status: "PENDING",
    },
  ]);
  await db.insert(s.discountCodes).values([
    { code: "WELCOME10", percentOff: 10, maxUses: 500 },
    { code: "SAVE200", amountOffEtb: 200, maxUses: 100 },
  ]);

  // ---- Self-help articles (FR-27). Dev content; real articles must be written and reviewed by professionals. ----
  const breathingGroup = crypto.randomUUID();
  const publishedAt = new Date();
  await db.insert(s.contentArticles).values([
    {
      translationGroup: breathingGroup,
      locale: "en",
      slug: "slow-breathing-for-worry",
      title: "Slow breathing when worry takes over",
      summary: "A simple exercise you can do anywhere in two minutes.",
      category: "anxiety",
      readingMinutes: 2,
      reviewedByProfessionalId: proIds[0]!,
      status: "PUBLISHED",
      publishedAt,
      body: "When we worry, we often breathe fast and shallow. Slowing the breath tells the body it is safe.\n\n## Try this\n\n1. Sit comfortably and relax your shoulders.\n2. Breathe in through your nose for 4 counts.\n3. Hold for 2 counts.\n4. Breathe out slowly through your mouth for 6 counts.\n5. Repeat for about two minutes.\n\nYou can also use our [guided breathing exercise](/self-help/breathing).\n\n## When to get help\n\nIf worry stops you from sleeping, working or enjoying things for more than two weeks, talking to a professional can help.",
    },
    {
      translationGroup: breathingGroup,
      locale: "am",
      slug: "slow-breathing-for-worry-am",
      title: "ጭንቀት ሲበዛ ቀስ ብሎ መተንፈስ",
      summary: "በማንኛውም ቦታ በሁለት ደቂቃ ውስጥ ሊያደርጉት የሚችሉት ቀላል ልምምድ።",
      category: "anxiety",
      readingMinutes: 2,
      reviewedByProfessionalId: proIds[0]!,
      status: "PUBLISHED",
      publishedAt,
      body: "ስንጨነቅ ብዙ ጊዜ በፍጥነት እና በአጭሩ እንተነፍሳለን። አተነፋፈስን ማዝገም ለሰውነት ደህና መሆኑን ይነግረዋል።\n\n## ይህን ይሞክሩ\n\n1. በምቾት ይቀመጡ፣ ትከሻዎን ያላሉ።\n2. በአፍንጫዎ ለ4 ቆጠራ ወደ ውስጥ ይተንፍሱ።\n3. ለ2 ቆጠራ ይያዙ።\n4. በአፍዎ ለ6 ቆጠራ ቀስ ብለው ወደ ውጭ ይተንፍሱ።\n5. ለሁለት ደቂቃ ያህል ይድገሙ።\n\nየእኛን [የአተነፋፈስ ልምምድ](/self-help/breathing) መጠቀምም ይችላሉ።",
    },
    {
      translationGroup: crypto.randomUUID(),
      locale: "en",
      slug: "better-sleep-small-steps",
      title: "Better sleep in small steps",
      summary: "Gentle habits that help your body rest.",
      category: "sleep",
      readingMinutes: 3,
      reviewedByProfessionalId: proIds[1]!,
      status: "PUBLISHED",
      publishedAt,
      body: "Poor sleep and low mood often go together. Small, steady changes help more than big ones.\n\n## Habits that help\n\n- Go to bed and wake up at the same time every day.\n- Put your phone away 30 minutes before sleep.\n- Avoid coffee and strong tea after midday.\n- If you cannot sleep after 20 minutes, get up and do something calm, then try again.\n\nIf sleep problems last more than a month, talk to a professional.",
    },
    {
      translationGroup: crypto.randomUUID(),
      locale: "en",
      slug: "living-with-grief",
      title: "Living with grief",
      summary: "There is no right way to grieve. Here are a few things that can help.",
      category: "grief",
      readingMinutes: 3,
      reviewedByProfessionalId: proIds[2]!,
      status: "PUBLISHED",
      publishedAt,
      body: "Grief can come in waves: sadness, anger, guilt or feeling nothing at all. All of these are normal.\n\n## What can help\n\n- Talk about the person you lost with people who knew them.\n- Keep simple routines: meals, sleep, a short walk.\n- Let yourself have good moments without guilt.\n\nIf grief makes it hard to function for many months, or you have thoughts of not wanting to live, please reach out for help.",
    },
  ]);

  await seedOrganizations({
    adminId: admin!.id,
    proIds,
    proUserIds,
    clientIds,
    passwordHash,
  });

  console.warn(`Seeded ${PROS.length} professionals, ${CLIENTS.length} clients, ${sample.length} bookings.`);
  console.warn(
    `Logins (password ${PASSWORD}): admin@healconnect.et, agent@healconnect.et, orgmanager1@healconnect.et, pro1@healconnect.et, client1@example.com`,
  );
}

// SEED_IF_EMPTY=true (set by Docker Compose): seed a new database only, never clear one that has data
async function shouldSeed() {
  if (!["true", "1"].includes(process.env.SEED_IF_EMPTY ?? "")) return true;
  const { rows } = await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM users");
  if (rows[0]!.n === 0) return true;
  console.warn("Database already has data: seed skipped");
  return false;
}

if (await shouldSeed()) await main();
await pool.end();
