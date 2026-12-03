// Prompt 5: GET /professionals filters, profile, specializations, only APPROVED and ACTIVE shown.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { professionals } from "../src/db/schema";
import { searchProfessionals } from "../src/features/discovery/discovery.service";
import { professionalSearchSchema } from "@healconnect/shared";
import { addisDate, createProfessional, request, resetDb } from "./helpers";

beforeEach(resetDb);

describe("GET /professionals", () => {
  it("shows only approved and active professionals", async () => {
    const ok = await createProfessional();
    await createProfessional({ status: "PENDING_REVIEW" });
    const inactive = await createProfessional();
    await db.update(professionals).set({ isActive: false }).where(eq(professionals.id, inactive.pro.id));
    const res = await request().get("/professionals").expect(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].id).toBe(ok.pro.id);
    // Never leaks private contact data
    expect(JSON.stringify(res.body)).not.toMatch(/personalPhone|clinicAddress|\+2519400/);
  });

  it("filters by type, city, language, specialization, gender, abroad, fee and session type", async () => {
    const psych = await createProfessional({ type: "PSYCHIATRIST", city: "Adama", languages: ["om"], specs: ["depression"], acceptsAbroad: true });
    await createProfessional({ type: "COUNSELOR", city: "Addis Ababa", languages: ["am"], specs: ["anxiety"] });
    const get = async (q: string) => (await request().get(`/professionals?${q}`).expect(200)).body;
    expect((await get("type=PSYCHIATRIST")).items.map((i: { id: string }) => i.id)).toEqual([psych.pro.id]);
    expect((await get("city=Adama")).total).toBe(1);
    expect((await get("language=om")).total).toBe(1);
    expect((await get("language=am,om")).total).toBe(2);
    expect((await get("specialization=depression")).total).toBe(1);
    expect((await get("acceptsAbroad=true")).total).toBe(1);
    expect((await get("gender=MALE")).total).toBe(0);
    expect((await get("maxFee=500")).total).toBe(0);
    expect((await get("currency=USD&maxFee=20")).total).toBe(2);
    expect((await get("sessionType=VIDEO")).total).toBe(2);
    expect((await get("sessionType=PHONE")).total).toBe(0);
  });

  it("searches by name and by condition in any language", async () => {
    await createProfessional({ specs: ["trauma"] });
    expect((await request().get("/professionals?q=Pro%20Person").expect(200)).body.total).toBe(1);
    expect((await request().get("/professionals?q=trauma").expect(200)).body.total).toBe(1);
    expect((await request().get(`/professionals?q=${encodeURIComponent("ቁስለት")}`).expect(200)).body.total).toBe(1);
    expect((await request().get("/professionals?q=zzzz").expect(200)).body.total).toBe(0);
  });

  it("paginates and validates input", async () => {
    for (let i = 0; i < 3; i++) await createProfessional();
    const p1 = await request().get("/professionals?pageSize=2&page=1").expect(200);
    const p2 = await request().get("/professionals?pageSize=2&page=2").expect(200);
    expect(p1.body.items).toHaveLength(2);
    expect(p2.body.items).toHaveLength(1);
    await request().get("/professionals?pageSize=999").expect(400);
  });

  it("filters available today and sorts by next available (clock pinned)", async () => {
    // Monday 7 Dec 2026, 08:00 Addis
    const now = new Date("2026-12-07T05:00:00Z");
    const monday = await createProfessional({ weekdays: [1] });
    await createProfessional({ weekdays: [3] });
    const f = professionalSearchSchema.parse({ availableToday: "true" });
    const today = await searchProfessionals(f, "en", now);
    expect(today.items.map((i) => i.id)).toEqual([monday.pro.id]);
    const sorted = await searchProfessionals(professionalSearchSchema.parse({ sort: "next_available" }), "en", now);
    expect(sorted.items[0]!.id).toBe(monday.pro.id);
    expect(sorted.items[0]!.nextAvailableAt).toBe("2026-12-07T07:00:00.000Z"); // 10:00 Addis (2h notice)
  });
});

describe("profile, slots and reference data", () => {
  it("returns a profile by slug with fees and translated specialties", async () => {
    const { pro } = await createProfessional({ specs: ["anxiety"] });
    const res = await request().get(`/professionals/${pro.slug}`).set("Accept-Language", "am").expect(200);
    expect(res.body.fees.length).toBeGreaterThan(0);
    expect(res.body.specializations[0].name).toBe("ጭንቀት");
    expect(res.body.city).toBe("Addis Ababa");
    expect(res.body).not.toHaveProperty("personalPhone");
    expect(res.body).not.toHaveProperty("clinicAddress");
  });

  it("hides unapproved profiles", async () => {
    const { pro } = await createProfessional({ status: "PENDING_REVIEW" });
    await request().get(`/professionals/${pro.slug}`).expect(404);
  });

  it("lists slots with Ethiopian dates", async () => {
    const { pro } = await createProfessional();
    const from = addisDate(2);
    const res = await request().get(`/professionals/${pro.id}/slots?from=${from}&days=3&durationMinutes=50`).expect(200);
    expect(res.body.days).toHaveLength(3);
    expect(res.body.days[0].slots.length).toBe(8); // 09:00..16:00
    expect(res.body.days[0].ethiopianDate).toMatch(/\d{4}$/);
  });

  it("lists specializations and crisis lines", async () => {
    const specs = await request().get("/specializations").set("Accept-Language", "om").expect(200);
    expect(specs.body.find((s: { slug: string }) => s.slug === "anxiety").name).toBe("Yaaddoo");
    const crisis = await request().get("/crisis-lines").expect(200);
    expect(crisis.body.lines[0].phone).toBe("991");
    expect(crisis.body.callCenter).toBe("+251900000000");
  });
});
