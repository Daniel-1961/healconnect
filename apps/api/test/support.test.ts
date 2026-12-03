// Prompt 12 + 14: support tickets, crisis flagging, internal notes, agent console ordering.
import { beforeEach, describe, expect, it } from "vitest";
import { createClient, createStaff, request, resetDb } from "./helpers";

beforeEach(resetDb);

describe("support (FR-25, FR-18)", () => {
  it("client opens a ticket, agent replies, internal notes stay hidden from the client", async () => {
    const c = await createClient();
    const agent = await createStaff("SUPPORT_AGENT");
    const t = await request().post("/support/tickets").set("Authorization", c.auth).send({ subject: "Payment question", body: "My telebirr payment shows pending" }).expect(201);
    expect(t.body.isCrisis).toBe(false);
    await request().post(`/support/tickets/${t.body.id}/messages`).set("Authorization", agent.auth).send({ body: "We are checking it now." }).expect(201);
    await request().post(`/support/tickets/${t.body.id}/messages`).set("Authorization", agent.auth).send({ body: "Internal: check Chapa dashboard", isInternal: true }).expect(201);
    const clientView = await request().get(`/support/tickets/${t.body.id}/messages`).set("Authorization", c.auth).expect(200);
    expect(clientView.body.messages.map((m: { body: string }) => m.body)).toEqual(["My telebirr payment shows pending", "We are checking it now."]);
    expect(clientView.body.ticket.status).toBe("IN_PROGRESS");
    const agentView = await request().get(`/support/tickets/${t.body.id}/messages`).set("Authorization", agent.auth).expect(200);
    expect(agentView.body.messages).toHaveLength(3);
  });

  it("flags crisis tickets automatically and lists them first for agents", async () => {
    const c = await createClient();
    const agent = await createStaff("SUPPORT_AGENT");
    await request().post("/support/tickets").set("Authorization", c.auth).send({ subject: "Booking", body: "How do I change my time?" }).expect(201);
    const crisis = await request().post("/support/tickets").set("Authorization", c.auth).send({ subject: "Help", body: "I want to end my life" }).expect(201);
    expect(crisis.body.isCrisis).toBe(true);
    const list = await request().get("/agent/tickets").set("Authorization", agent.auth).expect(200);
    expect(list.body[0].id).toBe(crisis.body.id);
    expect(list.body[0].priority).toBe("CRISIS");
  });

  it("other clients cannot read a ticket; clients cannot use the agent console", async () => {
    const a = await createClient();
    const b = await createClient();
    const t = await request().post("/support/tickets").set("Authorization", a.auth).send({ subject: "Hi there", body: "Question" }).expect(201);
    await request().get(`/support/tickets/${t.body.id}/messages`).set("Authorization", b.auth).expect(404);
    await request().get("/agent/tickets").set("Authorization", a.auth).expect(403);
  });

  it("agents log phone calls as tickets and can escalate", async () => {
    const agent = await createStaff("SUPPORT_AGENT");
    const t = await request().post("/agent/tickets").set("Authorization", agent.auth).send({ subject: "Caller wants a psychiatrist in Adama", callerPhone: "+251911777888", note: "Prefers Afaan Oromo" }).expect(201);
    expect(t.body.channel).toBe("PHONE");
    await request().patch(`/agent/tickets/${t.body.id}`).set("Authorization", agent.auth).send({ status: "ESCALATED" }).expect(200);
    const list = await request().get("/agent/tickets?status=ESCALATED").set("Authorization", agent.auth).expect(200);
    expect(list.body).toHaveLength(1);
  });
});
