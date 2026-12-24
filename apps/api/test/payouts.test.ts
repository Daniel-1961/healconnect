// Payouts: the saved account from Chapa's bank list, the transfer fee, the waiting period, automatic payouts
// under the daily limit, sending through Chapa on approval, failures and the payout webhook.
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { config } from "../src/config";
import { db } from "../src/db";
import { earningEntries, payouts, professionals } from "../src/db/schema";
import { sweepPayouts } from "../src/features/payouts/payouts.service";
import { mockPayments } from "../src/providers/payments";
import { createProfessional, createStaff, request, resetDb, setPayoutAccount } from "./helpers";

beforeEach(resetDb);
afterEach(() => {
  mockPayments.transferDefault = "SUCCESSFUL";
  mockPayments.transferError = null;
});

const HOUR = 3600_000;

async function setPayoutSettings(
  s: Partial<{ holdHours: number; feePercent: number; transfersEnabled: boolean; autoDailyLimitEtb: number }>,
) {
  const sa = await createStaff("SUPER_ADMIN");
  await request()
    .put("/admin/settings")
    .set("Authorization", sa.auth)
    .send({ payouts: { holdHours: 48, feePercent: 0, transfersEnabled: false, autoDailyLimitEtb: 0, ...s } })
    .expect(200);
}

async function proWithBalance(amount: number, { accountAgeHours = 72 } = {}) {
  const pr = await createProfessional();
  await db
    .insert(earningEntries)
    .values({ professionalId: pr.pro.id, type: "ADJUSTMENT", amount, currency: "ETB" });
  await setPayoutAccount(pr.auth);
  await db
    .update(professionals)
    .set({ payoutAccountChangedAt: new Date(Date.now() - accountAgeHours * HOUR) })
    .where(eq(professionals.id, pr.pro.id));
  return pr;
}

const earnings = async (auth: string) =>
  (await request().get("/pro/earnings").set("Authorization", auth).expect(200)).body;
const payoutRow = async (id: string) => (await db.select().from(payouts).where(eq(payouts.id, id)))[0]!;

describe("the payout account", () => {
  it("comes from Chapa's list of banks and wallets; numbers are checked and masked", async () => {
    const pr = await createProfessional();
    const banks = await request().get("/payout-banks").set("Authorization", pr.auth).expect(200);
    expect(banks.body[0]).toMatchObject({ isMobileMoney: true }); // wallets first
    expect(banks.body.map((b: { name: string }) => b.name)).toContain("telebirr");
    await request().get("/payout-banks").expect(401);

    const bad = await request()
      .put("/pro/payout-account")
      .set("Authorization", pr.auth)
      .send({ bankCode: "999", accountName: "X Y", accountNumber: "1000123456789" });
    expect(bad.body.error.code).toBe("UNKNOWN_BANK");
    const badWallet = await request()
      .put("/pro/payout-account")
      .set("Authorization", pr.auth)
      .send({ bankCode: "855", accountName: "X Y", accountNumber: "12345" });
    expect(badWallet.body.error.code).toBe("INVALID_WALLET_NUMBER");

    await setPayoutAccount(pr.auth, { bankCode: "855", accountNumber: "0911 22 33 44" });
    const e = await earnings(pr.auth);
    expect(e.payoutAccount).toMatchObject({
      method: "TELEBIRR",
      bankName: "telebirr",
      accountNumberMasked: "•••• 3344",
      fromList: true,
    });
    expect(JSON.stringify(e)).not.toContain("911223344");
  });

  it("a payout needs a saved account", async () => {
    const pr = await createProfessional();
    await db
      .insert(earningEntries)
      .values({ professionalId: pr.pro.id, type: "ADJUSTMENT", amount: 500, currency: "ETB" });
    const r = await request().post("/pro/payouts").set("Authorization", pr.auth).send({ amountEtb: 300 });
    expect(r.body.error.code).toBe("NO_PAYOUT_ACCOUNT");
  });
});

describe("fee and waiting period", () => {
  it("the fee is shown and taken from the payout; the payee receives the rest", async () => {
    await setPayoutSettings({ feePercent: 3 });
    const pr = await proWithBalance(3000);
    expect((await earnings(pr.auth)).terms).toMatchObject({ feePercent: 3, automatic: false });
    const r = await request()
      .post("/pro/payouts")
      .set("Authorization", pr.auth)
      .send({ amountEtb: 2000 })
      .expect(201);
    expect(r.body).toMatchObject({ status: "REQUESTED", amount: 2000, feeAmount: 60, automatic: false });
    const e = await earnings(pr.auth);
    expect(e.balance.ETB).toBe(1000);
    expect(e.payouts[0]).toMatchObject({ amount: 2000, feeAmount: 60, feePercent: 3 });
  });

  it("earnings from sessions wait for the waiting period before they can be withdrawn", async () => {
    await setPayoutSettings({ holdHours: 48 });
    const pr = await proWithBalance(300);
    await db.insert(earningEntries).values([
      {
        professionalId: pr.pro.id,
        type: "SESSION_EARNING",
        amount: 850,
        currency: "ETB",
        createdAt: new Date(Date.now() - HOUR),
      },
      {
        professionalId: pr.pro.id,
        type: "SESSION_EARNING",
        amount: 400,
        currency: "ETB",
        createdAt: new Date(Date.now() - 60 * HOUR),
      },
    ]);
    const e = await earnings(pr.auth);
    expect(e.withdraw).toMatchObject({ balance: 1550, waiting: 850, available: 700 });
    expect(new Date(e.withdraw.waitingUntil).getTime()).toBeGreaterThan(Date.now() + 46 * HOUR);
    const r = await request().post("/pro/payouts").set("Authorization", pr.auth).send({ amountEtb: 1000 });
    expect(r.body.error.code).toBe("PAYOUT_WAITING_PERIOD");
    await request().post("/pro/payouts").set("Authorization", pr.auth).send({ amountEtb: 700 }).expect(201);

    await setPayoutSettings({ holdHours: 0 });
    expect((await earnings(pr.auth)).withdraw.available).toBe(850);
  });
});

describe("automatic payouts through Chapa", () => {
  it("are sent at once under the daily limit; above it they wait for an admin", async () => {
    await setPayoutSettings({ transfersEnabled: true, autoDailyLimitEtb: 1500, feePercent: 2 });
    const pr = await proWithBalance(5000);
    const a = await request()
      .post("/pro/payouts")
      .set("Authorization", pr.auth)
      .send({ amountEtb: 1000 })
      .expect(201);
    expect(a.body).toMatchObject({ status: "PAID", automatic: true, feeAmount: 20 });
    expect((await payoutRow(a.body.id)).providerReference).toBe(`po-${a.body.id}`);
    // 1000 already today: 600 more is over the 1500 limit
    const b = await request()
      .post("/pro/payouts")
      .set("Authorization", pr.auth)
      .send({ amountEtb: 600 })
      .expect(201);
    expect(b.body).toMatchObject({ status: "REQUESTED", automatic: false });
  });

  it("wait for an admin when the account changed in the last 48 hours", async () => {
    await setPayoutSettings({ transfersEnabled: true, autoDailyLimitEtb: 5000 });
    const pr = await proWithBalance(2000, { accountAgeHours: 1 });
    const r = await request()
      .post("/pro/payouts")
      .set("Authorization", pr.auth)
      .send({ amountEtb: 500 })
      .expect(201);
    expect(r.body.status).toBe("REQUESTED");
  });

  it("never happen while Chapa transfers are off, even with a limit", async () => {
    await setPayoutSettings({ transfersEnabled: false, autoDailyLimitEtb: 5000 });
    const pr = await proWithBalance(2000);
    const r = await request()
      .post("/pro/payouts")
      .set("Authorization", pr.auth)
      .send({ amountEtb: 500 })
      .expect(201);
    expect(r.body.status).toBe("REQUESTED");
    expect((await earnings(pr.auth)).terms.automatic).toBe(false);
  });
});

describe("sending on approval, failures and the webhook", () => {
  it("approving sends the transfer; a refused transfer returns the whole amount", async () => {
    await setPayoutSettings({ transfersEnabled: true, feePercent: 3 });
    const admin = await createStaff("ADMIN");
    const pr = await proWithBalance(3000);
    const ok = await request()
      .post("/pro/payouts")
      .set("Authorization", pr.auth)
      .send({ amountEtb: 1000 })
      .expect(201);
    const sent = await request()
      .post(`/admin/payouts/${ok.body.id}/approve`)
      .set("Authorization", admin.auth)
      .send({})
      .expect(200);
    expect(sent.body).toMatchObject({ sent: true, status: "PAID" });

    const bad = await request()
      .post("/pro/payouts")
      .set("Authorization", pr.auth)
      .send({ amountEtb: 1000 })
      .expect(201);
    mockPayments.transferError = "Invalid account number";
    const failed = await request()
      .post(`/admin/payouts/${bad.body.id}/approve`)
      .set("Authorization", admin.auth)
      .send({})
      .expect(200);
    expect(failed.body).toMatchObject({ status: "FAILED", failureReason: "Invalid account number" });
    const e = await earnings(pr.auth);
    expect(e.balance.ETB).toBe(2000); // 3000 - 1000 paid; the failed 1000 came back
    expect(e.payouts[0]).toMatchObject({ status: "FAILED", failureReason: "Invalid account number" });
  });

  it("a transfer still with Chapa is settled by the webhook or by the sweep", async () => {
    await setPayoutSettings({ transfersEnabled: true, autoDailyLimitEtb: 5000 });
    mockPayments.transferDefault = "PENDING";
    const pr = await proWithBalance(3000);
    const a = await request()
      .post("/pro/payouts")
      .set("Authorization", pr.auth)
      .send({ amountEtb: 1000 })
      .expect(201);
    const b = await request()
      .post("/pro/payouts")
      .set("Authorization", pr.auth)
      .send({ amountEtb: 1000 })
      .expect(201);
    expect([a.body.status, b.body.status]).toEqual(["PROCESSING", "PROCESSING"]);

    // Webhook: success for the first
    mockPayments.transferOutcomes.set(`po-${a.body.id}`, "SUCCESSFUL");
    const { body, signature } = mockPayments.signedWebhook(
      `po-${a.body.id}`,
      "SUCCESSFUL",
      undefined,
      "PAYOUT",
    );
    await request()
      .post("/payments/webhook/mock")
      .set("Content-Type", "application/json")
      .set("x-mock-signature", signature)
      .send(body)
      .expect(200);
    expect((await payoutRow(a.body.id)).status).toBe("PAID");

    // Sweep: the second failed at Chapa
    mockPayments.transferOutcomes.set(`po-${b.body.id}`, "FAILED");
    await sweepPayouts(new Date(Date.now() + 10 * 60_000));
    expect((await payoutRow(b.body.id)).status).toBe("FAILED");
    expect((await earnings(pr.auth)).balance.ETB).toBe(2000);
  });

  it("without Chapa transfers, the admin approves, sends by hand and marks it paid", async () => {
    await setPayoutSettings({ transfersEnabled: false });
    const admin = await createStaff("ADMIN");
    const pr = await proWithBalance(1000);
    const p = await request()
      .post("/pro/payouts")
      .set("Authorization", pr.auth)
      .send({ amountEtb: 800 })
      .expect(201);
    const ap = await request()
      .post(`/admin/payouts/${p.body.id}/approve`)
      .set("Authorization", admin.auth)
      .send({})
      .expect(200);
    expect(ap.body.sent).toBeUndefined();
    expect((await payoutRow(p.body.id)).status).toBe("APPROVED");
    await request()
      .post(`/admin/payouts/${p.body.id}/mark-paid`)
      .set("Authorization", admin.auth)
      .send({ transferReference: "FT2412XYZ" })
      .expect(200);
    expect((await payoutRow(p.body.id)).status).toBe("PAID");
  });

  it("only a super admin changes the payout settings", async () => {
    const admin = await createStaff("ADMIN");
    await request()
      .put("/admin/settings")
      .set("Authorization", admin.auth)
      .send({ payouts: { holdHours: 1, feePercent: 1, transfersEnabled: true, autoDailyLimitEtb: 1 } })
      .expect(403);
    await setPayoutSettings({
      holdHours: 24,
      feePercent: 2.5,
      transfersEnabled: true,
      autoDailyLimitEtb: 3000,
    });
    const s = await request().get("/admin/settings").set("Authorization", admin.auth).expect(200);
    expect(s.body.payouts).toEqual({
      holdHours: 24,
      feePercent: 2.5,
      transfersEnabled: true,
      autoDailyLimitEtb: 3000,
    });
  });
});

describe("Chapa transfer approval (URL verification)", () => {
  const SECRET = "test-approval-secret";
  const original = { secret: config.CHAPA_APPROVAL_SECRET, require: config.CHAPA_APPROVAL_REQUIRE_SIGNATURE };
  beforeEach(() => {
    config.CHAPA_APPROVAL_SECRET = SECRET;
    config.CHAPA_APPROVAL_REQUIRE_SIGNATURE = true;
  });
  afterEach(() => {
    config.CHAPA_APPROVAL_SECRET = original.secret;
    config.CHAPA_APPROVAL_REQUIRE_SIGNATURE = original.require;
  });
  const ask = (body: object, signature?: string) => {
    const raw = JSON.stringify(body);
    return request()
      .post("/payments/chapa/transfer-approval")
      .set("Content-Type", "application/json")
      .set("Chapa-Signature", signature ?? crypto.createHmac("sha256", SECRET).update(raw).digest("hex"))
      .send(raw);
  };
  async function sending(amountEtb = 1000) {
    await setPayoutSettings({ transfersEnabled: true, autoDailyLimitEtb: 5000, feePercent: 3 });
    mockPayments.transferDefault = "PENDING";
    const pr = await proWithBalance(3000);
    const r = await request()
      .post("/pro/payouts")
      .set("Authorization", pr.auth)
      .send({ amountEtb })
      .expect(201);
    expect(r.body.status).toBe("PROCESSING");
    return { ref: `po-${r.body.id}`, id: r.body.id as string };
  }

  it("approves our own payout being sent, with the amount after the fee and the same account", async () => {
    const { ref } = await sending(1000);
    const body = {
      reference: ref,
      amount: "970.00",
      bank: "CBE",
      account_name: "X Y",
      account_number: "1000123456789",
    };
    await ask(body).expect(200);
    // The signature may also be made from the secret itself (Chapa's docs are unclear)
    await ask(body, crypto.createHmac("sha256", SECRET).update(SECRET).digest("hex")).expect(200);
  });

  it("refuses a bad signature, unknown references, other amounts or accounts, and settled payouts", async () => {
    const { ref, id } = await sending(1000);
    const good = { reference: ref, amount: "970.00", account_number: "1000123456789" };
    await ask(good, "deadbeef").expect(400);
    await ask({ ...good, reference: "MYMER3434989" }).expect(400);
    await ask({ ...good, reference: `po-${crypto.randomUUID()}` }).expect(400);
    await ask({ ...good, amount: "1000.00" }).expect(400);
    await ask({ ...good, account_number: "1000999999999" }).expect(400);
    await db.update(payouts).set({ status: "PAID" }).where(eq(payouts.id, id));
    await ask(good).expect(400);
  });

  it("refuses everything while no approval secret is set", async () => {
    const { ref } = await sending(1000);
    config.CHAPA_APPROVAL_SECRET = "";
    await ask({ reference: ref, amount: "970", account_number: "1000123456789" }).expect(400);
  });

  it("with the signature check off, still approves only a matching payout", async () => {
    const { ref } = await sending(1000);
    config.CHAPA_APPROVAL_REQUIRE_SIGNATURE = false;
    await ask({ reference: ref, amount: "970", account_number: "1000123456789" }, "wrong").expect(200);
    await ask({ reference: ref, amount: "999", account_number: "1000123456789" }, "wrong").expect(400);
  });

  it("matches wallet numbers in either form", async () => {
    await setPayoutSettings({ transfersEnabled: true, autoDailyLimitEtb: 5000 });
    mockPayments.transferDefault = "PENDING";
    const pr = await proWithBalance(3000);
    await setPayoutAccount(pr.auth, { bankCode: "855", accountNumber: "0911223344" });
    await db
      .update(professionals)
      .set({ payoutAccountChangedAt: new Date(Date.now() - 72 * HOUR) })
      .where(eq(professionals.id, pr.pro.id));
    const r = await request()
      .post("/pro/payouts")
      .set("Authorization", pr.auth)
      .send({ amountEtb: 500 })
      .expect(201);
    const ref = `po-${r.body.id}`;
    await ask({ reference: ref, amount: "500", account_number: "251911223344" }).expect(200);
    await ask({ reference: ref, amount: "500", account_number: "0911223344" }).expect(200);
  });
});
