// Prompt 19: self-help CMS, public articles in three languages, self-check saving (FR-27).
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { selfCheckResults } from "../src/db/schema";
import { createClient, createProfessional, createStaff, request, resetDb } from "./helpers";

beforeEach(resetDb);

const article = {
  locale: "en",
  slug: "calm-breathing",
  title: "Calm breathing for worry",
  summary: "A two-minute exercise.",
  body: "## Try this\n\nBreathe in slowly for 4 counts.",
  category: "anxiety",
};

describe("self-help CMS (FR-27)", () => {
  it("drafts are hidden; publishing needs an approved reviewer; then the article is public", async () => {
    const admin = await createStaff("ADMIN");
    const reviewer = await createProfessional();
    const pending = await createProfessional({ status: "PENDING_REVIEW" });
    const a = await request()
      .post("/admin/content")
      .set("Authorization", admin.auth)
      .send(article)
      .expect(201);
    expect(a.body.readingMinutes).toBe(1);
    expect((await request().get("/self-help/articles").expect(200)).body).toHaveLength(0);
    await request().get("/self-help/articles/calm-breathing").expect(404);

    const r = await request()
      .post(`/admin/content/${a.body.id}/status`)
      .set("Authorization", admin.auth)
      .send({ status: "PUBLISHED" })
      .expect(400);
    expect(r.body.error.code).toBe("NEEDS_REVIEWER");
    await request()
      .patch(`/admin/content/${a.body.id}`)
      .set("Authorization", admin.auth)
      .send({ reviewedByProfessionalId: pending.pro.id })
      .expect(400);
    await request()
      .patch(`/admin/content/${a.body.id}`)
      .set("Authorization", admin.auth)
      .send({ reviewedByProfessionalId: reviewer.pro.id })
      .expect(200);
    await request()
      .post(`/admin/content/${a.body.id}/status`)
      .set("Authorization", admin.auth)
      .send({ status: "PUBLISHED" })
      .expect(200);

    const list = await request().get("/self-help/articles").query({ category: "anxiety" }).expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].body).toBeUndefined(); // list stays light
    const one = await request().get("/self-help/articles/calm-breathing").expect(200);
    expect(one.body.reviewedBy).toContain(reviewer.pro.fullName);
    const search = await request().get("/self-help/articles").query({ q: "4 counts" }).expect(200);
    expect(search.body).toHaveLength(1);
  });

  it("translations share a group; the reader gets their language when it exists", async () => {
    const admin = await createStaff("ADMIN");
    const reviewer = await createProfessional();
    const en = await request()
      .post("/admin/content")
      .set("Authorization", admin.auth)
      .send({ ...article, reviewedByProfessionalId: reviewer.pro.id })
      .expect(201);
    const am = await request()
      .post("/admin/content")
      .set("Authorization", admin.auth)
      .send({
        ...article,
        locale: "am",
        slug: "calm-breathing-am",
        title: "ለጭንቀት የተረጋጋ አተነፋፈስ",
        translationOf: en.body.id,
        reviewedByProfessionalId: reviewer.pro.id,
      })
      .expect(201);
    await request()
      .post("/admin/content")
      .set("Authorization", admin.auth)
      .send({ ...article, locale: "am", slug: "other-am", translationOf: en.body.id })
      .expect(409);
    for (const id of [en.body.id, am.body.id])
      await request()
        .post(`/admin/content/${id}/status`)
        .set("Authorization", admin.auth)
        .send({ status: "PUBLISHED" })
        .expect(200);
    const res = await request().get("/self-help/articles/calm-breathing").query({ locale: "am" }).expect(200);
    expect(res.body.title).toBe("ለጭንቀት የተረጋጋ አተነፋፈስ");
    expect(res.body.translations).toHaveLength(2);
    const omList = await request().get("/self-help/articles").query({ locale: "om" }).expect(200);
    expect(omList.body).toHaveLength(0);
  });

  it("only admins use the CMS", async () => {
    const agent = await createStaff("SUPPORT_AGENT");
    const c = await createClient();
    await request().post("/admin/content").set("Authorization", agent.auth).send(article).expect(403);
    await request().get("/admin/content").set("Authorization", c.auth).expect(403);
  });
});

describe("self-check results", () => {
  it("the server scores the answers itself and keeps only score and band", async () => {
    const c = await createClient();
    const res = await request()
      .post("/self-checks")
      .set("Authorization", c.auth)
      .send({ tool: "phq9", answers: [3, 3, 2, 2, 1, 1, 0, 0, 0] })
      .expect(201);
    expect(res.body.score).toBe(12);
    expect(res.body.band).toBe("moderate");
    expect(res.body.suggestHelp).toBe(true);
    await request()
      .post("/self-checks")
      .set("Authorization", c.auth)
      .send({ tool: "gad7", answers: [1, 1] })
      .expect(400);
    const [row] = await db.select().from(selfCheckResults).where(eq(selfCheckResults.clientId, c.client.id));
    expect(Object.keys(row!)).not.toContain("answers");
    const other = await createClient();
    expect(
      (await request().get("/self-checks").set("Authorization", other.auth).expect(200)).body,
    ).toHaveLength(0);
    await request().delete(`/self-checks/${row!.id}`).set("Authorization", other.auth).expect(204);
    expect((await request().get("/self-checks").set("Authorization", c.auth).expect(200)).body).toHaveLength(
      1,
    );
    await request().delete(`/self-checks/${row!.id}`).set("Authorization", c.auth).expect(204);
    expect((await request().get("/self-checks").set("Authorization", c.auth).expect(200)).body).toHaveLength(
      0,
    );
  });
});
