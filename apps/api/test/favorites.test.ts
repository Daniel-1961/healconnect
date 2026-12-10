// WEB-22: saved professionals. The list returns the same cards as search, newest saved first, and only
// profiles that are still public. Saving twice is harmless; only clients can save.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { favoriteProfessionals, professionals } from "../src/db/schema";
import { createClient, createProfessional, request, resetDb } from "./helpers";

beforeEach(resetDb);

describe("/me/favorites", () => {
  it("saves, lists as search cards (newest first) and removes", async () => {
    const c = await createClient();
    const first = await createProfessional();
    const second = await createProfessional();
    await request().put(`/me/favorites/${first.pro.id}`).set("Authorization", c.auth).expect(204);
    await request().put(`/me/favorites/${second.pro.id}`).set("Authorization", c.auth).expect(204);
    // Saving again changes nothing
    await request().put(`/me/favorites/${second.pro.id}`).set("Authorization", c.auth).expect(204);
    // Make the order certain: the first one was saved a minute earlier
    await db
      .update(favoriteProfessionals)
      .set({ createdAt: new Date(Date.now() - 60_000) })
      .where(eq(favoriteProfessionals.professionalId, first.pro.id));

    const list = (await request().get("/me/favorites").set("Authorization", c.auth).expect(200)).body;
    expect(list.map((p: { id: string }) => p.id)).toEqual([second.pro.id, first.pro.id]);
    // Same shape as a search card: name, slug, price, rating and next free time, no private contact data
    const search = (await request().get("/professionals").expect(200)).body.items[0];
    expect(Object.keys(list[0]).sort()).toEqual(Object.keys(search).sort());
    expect(JSON.stringify(list)).not.toMatch(/personalPhone|clinicAddress|\+2519400/);

    await request().delete(`/me/favorites/${second.pro.id}`).set("Authorization", c.auth).expect(204);
    const after = (await request().get("/me/favorites").set("Authorization", c.auth).expect(200)).body;
    expect(after.map((p: { id: string }) => p.id)).toEqual([first.pro.id]);
  });

  it("hides saved professionals who are no longer public", async () => {
    const c = await createClient();
    const pro = await createProfessional();
    await request().put(`/me/favorites/${pro.pro.id}`).set("Authorization", c.auth).expect(204);
    await db.update(professionals).set({ isActive: false }).where(eq(professionals.id, pro.pro.id));
    expect((await request().get("/me/favorites").set("Authorization", c.auth).expect(200)).body).toEqual([]);
    await db
      .update(professionals)
      .set({ isActive: true, status: "SUSPENDED" })
      .where(eq(professionals.id, pro.pro.id));
    expect((await request().get("/me/favorites").set("Authorization", c.auth).expect(200)).body).toEqual([]);
  });

  it("keeps each client's list private and is for clients only", async () => {
    const a = await createClient();
    const b = await createClient();
    const pro = await createProfessional();
    await request().put(`/me/favorites/${pro.pro.id}`).set("Authorization", a.auth).expect(204);
    expect((await request().get("/me/favorites").set("Authorization", b.auth).expect(200)).body).toEqual([]);
    await request().get("/me/favorites").expect(401);
    await request().get("/me/favorites").set("Authorization", pro.auth).expect(403);
  });
});
