// Prompt 6: onboarding, uploads, submit, change review, availability.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { professionals, verificationRecords } from "../src/db/schema";
import { PASSWORD, createProfessional, request, resetDb } from "./helpers";

beforeEach(resetDb);

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

async function newApplicant() {
  const res = await request()
    .post("/auth/pro/signup")
    .send({
      email: `doc${Date.now()}@test.et`,
      password: PASSWORD,
      fullName: "Dr Abebe Kebede",
      phone: `+2519${String(Date.now()).slice(-8)}`,
      consent: true,
    })
    .expect(201);
  return `Bearer ${res.body.accessToken}`;
}

const fullData = {
  personal: { fullName: "Dr Abebe Kebede", gender: "MALE", city: "Addis Ababa", phone: "+251911000777" },
  professionalType: "PSYCHIATRIST",
  qualifications: [{ degree: "MD Psychiatry", institution: "Addis Ababa University", year: 2015 }],
  license: { number: "MH-1234", issuedBy: "Ministry of Health" },
  specializations: ["anxiety", "depression"],
  languages: ["am", "en"],
  yearsExperience: 9,
  bio: "I help adults with anxiety and low mood. I listen without judgment and we go at your pace together.",
  fees: [
    { sessionType: "VIDEO", durationMinutes: 50, priceEtb: 1200, priceUsd: 30 },
    { sessionType: "CHAT", durationMinutes: 30, priceEtb: 500, priceUsd: 12 },
  ],
  weeklyHours: [{ weekday: 1, startTime: "09:00", endTime: "12:00" }],
  freeFollowUpDays: 7,
};

describe("professional onboarding (FR-11, FR-21)", () => {
  it("saves steps, blocks incomplete submit, then submits for review", async () => {
    const auth = await newApplicant();
    await request()
      .put("/pro/onboarding")
      .set("Authorization", auth)
      .send({ step: 1, data: { personal: fullData.personal } })
      .expect(200);
    const early = await request().post("/pro/submit").set("Authorization", auth).expect(400);
    expect(early.body.error.code).toBe("INCOMPLETE");

    await request()
      .put("/pro/onboarding")
      .set("Authorization", auth)
      .send({ step: 9, data: fullData })
      .expect(200);
    await request()
      .post("/pro/documents")
      .set("Authorization", auth)
      .field("kind", "LICENSE")
      .attach("file", PDF, "license.pdf")
      .expect(201);
    await request()
      .post("/pro/documents")
      .set("Authorization", auth)
      .field("kind", "ID_CARD")
      .attach("file", PNG, "id.png")
      .expect(201);

    const me = await request().get("/pro/me").set("Authorization", auth).expect(200);
    expect(me.body.completeness.missing).toEqual([]);
    expect(me.body.sessionTypes.sort()).toEqual(["CHAT", "VIDEO"]);

    await request().post("/pro/submit").set("Authorization", auth).expect(200);
    const after = await request().get("/pro/me").set("Authorization", auth).expect(200);
    expect(after.body.status).toBe("PENDING_REVIEW");
    // Still not public
    await request().get(`/professionals/${after.body.slug}`).expect(404);
  });

  it("rejects bad uploads (wrong type, virus, too large)", async () => {
    const auth = await newApplicant();
    const exe = await request()
      .post("/pro/documents")
      .set("Authorization", auth)
      .field("kind", "LICENSE")
      .attach("file", Buffer.from("MZ...."), "x.pdf");
    expect(exe.body.error.code).toBe("BAD_FILE_TYPE");
    const eicar = Buffer.concat([
      PDF,
      Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"),
    ]);
    const v = await request()
      .post("/pro/documents")
      .set("Authorization", auth)
      .field("kind", "LICENSE")
      .attach("file", eicar, "l.pdf");
    expect(v.body.error.code).toBe("FILE_INFECTED");
    const big = Buffer.concat([PDF, Buffer.alloc(11 * 1024 * 1024)]);
    const b = await request()
      .post("/pro/documents")
      .set("Authorization", auth)
      .field("kind", "LICENSE")
      .attach("file", big, "big.pdf");
    expect(b.status).toBe(413);
    const pdfPhoto = await request()
      .post("/pro/documents")
      .set("Authorization", auth)
      .field("kind", "PHOTO")
      .attach("file", PDF, "me.pdf");
    expect(pdfPhoto.body.error.code).toBe("BAD_FILE_TYPE");
  });

  it("sends type or license changes of an approved professional to admin review", async () => {
    const { pro, auth } = await createProfessional({ type: "COUNSELOR" });
    const r = await request()
      .put("/pro/onboarding")
      .set("Authorization", auth)
      .send({ data: { professionalType: "PSYCHIATRIST", bio: "Updated bio text that is long enough." } })
      .expect(200);
    expect(r.body.needsReview).toBe(true);
    const [p] = await db.select().from(professionals).where(eq(professionals.id, pro.id));
    expect(p!.type).toBe("COUNSELOR"); // public value unchanged until approved
    expect(p!.bio).toBe("Updated bio text that is long enough."); // normal fields change right away
    expect((p!.pendingChanges as { type: string }).type).toBe("PSYCHIATRIST");
    const recs = await db
      .select()
      .from(verificationRecords)
      .where(eq(verificationRecords.professionalId, pro.id));
    expect(recs.some((x) => x.decision === "SUBMITTED")).toBe(true);
  });

  it("updates price index when fees change", async () => {
    const { pro, auth } = await createProfessional();
    await request()
      .put("/pro/onboarding")
      .set("Authorization", auth)
      .send({ data: { fees: [{ sessionType: "VOICE", durationMinutes: 30, priceEtb: 300, priceUsd: 8 }] } })
      .expect(200);
    const [p] = await db.select().from(professionals).where(eq(professionals.id, pro.id));
    expect(p!.fromPriceEtb).toBe(300);
    expect(p!.sessionTypes).toEqual(["VOICE"]);
  });
});

describe("schedule and dashboard", () => {
  it("sets weekly hours, rejects overlaps, adds days off", async () => {
    const { auth } = await createProfessional();
    await request()
      .put("/pro/availability")
      .set("Authorization", auth)
      .send({
        weeklyHours: [
          { weekday: 1, startTime: "09:00", endTime: "12:00" },
          { weekday: 1, startTime: "11:00", endTime: "13:00" },
        ],
      })
      .expect(400);
    await request()
      .put("/pro/availability")
      .set("Authorization", auth)
      .send({ weeklyHours: [{ weekday: 2, startTime: "09:00", endTime: "12:00" }] })
      .expect(200);
    const off = await request()
      .post("/pro/time-off")
      .set("Authorization", auth)
      .send({ startDate: "2099-01-01", endDate: "2099-01-03" })
      .expect(201);
    expect((await request().get("/pro/time-off").set("Authorization", auth)).body).toHaveLength(1);
    await request().delete(`/pro/time-off/${off.body.id}`).set("Authorization", auth).expect(204);
  });

  it("refuses overlapping or repeated hours from the profile's schedule step too", async () => {
    const { auth } = await createProfessional();
    const thu = { weekday: 4, startTime: "14:00", endTime: "17:00" };
    const r = await request()
      .put("/pro/onboarding")
      .set("Authorization", auth)
      .send({ data: { weeklyHours: [thu, thu] } })
      .expect(400);
    expect(r.body.error.code).toBe("HOURS_OVERLAP");
    await request()
      .put("/pro/onboarding")
      .set("Authorization", auth)
      .send({ data: { weeklyHours: [thu, { weekday: 4, startTime: "17:00", endTime: "20:00" }] } })
      .expect(200);
  });

  it("returns a dashboard and blocks clients from /pro", async () => {
    const { auth } = await createProfessional();
    const d = await request().get("/pro/dashboard").set("Authorization", auth).expect(200);
    expect(d.body).toMatchObject({ today: [], upcoming: [], earningsThisMonth: { ETB: 0, USD: 0 } });
    await request().get("/pro/dashboard").expect(401);
  });
});

describe("profile photo", () => {
  it("is shown publicly once approved, and a missing file gives a clean 404", async () => {
    const { pro, auth } = await createProfessional({ status: "PENDING_REVIEW" });
    await request()
      .post("/pro/documents")
      .set("Authorization", auth)
      .field("kind", "PHOTO")
      .attach("file", PNG, "me.png")
      .expect(201);
    const [row] = await db.select().from(professionals).where(eq(professionals.id, pro.id));
    expect(row!.photoUrl).toMatch(new RegExp(`^/photos/${pro.id}\\?v=`));

    await request().get(`/photos/${pro.id}`).expect(404); // not approved yet
    await db.update(professionals).set({ status: "APPROVED" }).where(eq(professionals.id, pro.id));
    const img = await request().get(row!.photoUrl!).expect(200);
    expect(img.headers["content-type"]).toBe("image/png");
    expect(Buffer.compare(img.body as Buffer, PNG)).toBe(0);

    const { getStorage } = await import("../src/providers/storage");
    const { documents } = await import("../src/db/schema");
    const [doc] = await db.select().from(documents).where(eq(documents.ownerProfessionalId, pro.id));
    await getStorage().delete(doc!.storageKey);
    expect((await request().get(`/photos/${pro.id}`).expect(404)).body.error.code).toBe("FILE_GONE");
  });
});
