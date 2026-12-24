// Payouts to professionals and organizations. The admin decides in Settings:
//  - how long a session's earning waits before it can be withdrawn (the waiting period),
//  - the transfer fee in percent (taken from the payout, shown before confirming),
//  - whether payouts are sent through Chapa transfers at all, and
//  - the daily amount a payee can withdraw automatically, without an admin.
// Without Chapa transfers everything stays manual: an admin approves, sends the money and marks it paid.
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db, type Tx } from "../../db";
import { earningEntries, organizations, payouts, professionals } from "../../db/schema";
import { normalizePhone } from "@healconnect/shared";
import { decrypt, encrypt } from "../../lib/crypto";
import { badRequest } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { getSetting } from "../../lib/settings";
import { getPaymentProvider, type PayoutBank } from "../../providers/payments";
import { notify } from "../notifications/notify";

export interface PayoutSettings {
  holdHours: number;
  feePercent: number;
  transfersEnabled: boolean;
  autoDailyLimitEtb: number; // 0: every payout waits for an admin
}
export const PAYOUT_SETTING_DEFAULTS: PayoutSettings = {
  holdHours: 48,
  feePercent: 0,
  transfersEnabled: false,
  autoDailyLimitEtb: 0,
};
/** After the payout account changes, automatic payouts wait this long (a stolen login cannot cash out at once). */
export const ACCOUNT_CHANGE_WAIT_HOURS = 48;
const HOUR = 3600_000;
/** Midnight in Addis Ababa (UTC+3 all year) for the day `now` is in. */
const addisDayStart = (now: Date) => {
  const offset = 3 * HOUR;
  return new Date(Math.floor((now.getTime() + offset) / (24 * HOUR)) * 24 * HOUR - offset);
};

export async function getPayoutSettings(): Promise<PayoutSettings> {
  return {
    ...PAYOUT_SETTING_DEFAULTS,
    ...(await getSetting<Partial<PayoutSettings>>("payout_settings", {})),
  };
}

/** The fee is rounded to whole birr and never more than the amount. */
export const payoutFee = (amount: number, percent: number) =>
  Math.min(amount, Math.max(0, Math.round((amount * percent) / 100)));

// ---------- Banks and wallets ----------

let bankCache: { at: number; banks: PayoutBank[] } | null = null;
/** Chapa's list of banks and wallets, kept for six hours. */
export async function payoutBanks(): Promise<PayoutBank[]> {
  if (bankCache && Date.now() - bankCache.at < 6 * HOUR) return bankCache.banks;
  try {
    const banks = (await getPaymentProvider().listBanks()).sort(
      (a, b) => Number(b.isMobileMoney) - Number(a.isMobileMoney) || a.name.localeCompare(b.name),
    );
    if (banks.length) bankCache = { at: Date.now(), banks };
    return banks;
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "could not load the payout bank list");
    if (bankCache) return bankCache.banks;
    throw badRequest(
      "The list of banks is not available right now. Please try again later.",
      "BANKS_UNAVAILABLE",
    );
  }
}
export const resetBankCache = () => void (bankCache = null);

// ---------- Balances ----------

type Payee = { professionalId: string } | { organizationId: string };
const ownerWhere = (p: Payee) =>
  "professionalId" in p
    ? eq(earningEntries.professionalId, p.professionalId)
    : eq(earningEntries.organizationId, p.organizationId);

/**
 * balance: everything earned minus payouts. waiting: session earnings still inside the waiting period.
 * available: what can be withdrawn now. waitingUntil: when the oldest waiting earning becomes available.
 */
export async function payeeBalance(p: Payee, tx: Tx | typeof db = db, now = new Date()) {
  const { holdHours } = await getPayoutSettings();
  const since = new Date(now.getTime() - holdHours * HOUR);
  const [row] = await tx
    .select({
      balance: sql<number>`coalesce(sum(${earningEntries.amount}), 0)::int`,
      waiting: sql<number>`coalesce(sum(${earningEntries.amount}) filter (where ${earningEntries.type} = 'SESSION_EARNING' and ${earningEntries.amount} > 0 and ${earningEntries.createdAt} > ${since}), 0)::int`,
      oldestWaiting: sql<Date | null>`min(${earningEntries.createdAt}) filter (where ${earningEntries.type} = 'SESSION_EARNING' and ${earningEntries.amount} > 0 and ${earningEntries.createdAt} > ${since})`,
    })
    .from(earningEntries)
    .where(and(ownerWhere(p), eq(earningEntries.currency, "ETB")));
  const balance = row?.balance ?? 0;
  const waiting = Math.min(Math.max(0, balance), row?.waiting ?? 0);
  const oldest = row?.oldestWaiting ? new Date(row.oldestWaiting) : null;
  return {
    balance,
    waiting,
    available: Math.max(0, balance - waiting),
    waitingUntil: oldest ? new Date(oldest.getTime() + holdHours * HOUR).toISOString() : null,
  };
}

// ---------- The saved account ----------

/**
 * Check a new payout account against Chapa's list and prepare the columns to save. A wallet is paid by phone
 * number, kept as +2519…; Chapa is sent the local form 09….
 */
export async function accountColumns(input: {
  bankCode: string;
  accountName: string;
  accountNumber: string;
}) {
  const bank = (await payoutBanks()).find((b) => b.code === input.bankCode);
  if (!bank) throw badRequest("Choose a bank or wallet from the list", "UNKNOWN_BANK");
  let number = input.accountNumber.replace(/[\s-]/g, "");
  if (bank.isMobileMoney) {
    number = normalizePhone(number);
    if (!/^\+251[79]\d{8}$/.test(number))
      throw badRequest("Enter the wallet's Ethiopian phone number", "INVALID_WALLET_NUMBER");
  } else if (!/^\d{6,20}$/.test(number)) {
    throw badRequest("An account number has only digits", "INVALID_ACCOUNT_NUMBER");
  }
  return {
    payoutMethod: (bank.isMobileMoney ? "TELEBIRR" : "BANK") as "TELEBIRR" | "BANK",
    payoutAccountName: input.accountName,
    payoutAccountNumberMasked: `•••• ${number.slice(-4)}`,
    payoutAccountNumberEncrypted: encrypt(number),
    payoutBankName: bank.name,
    payoutBankCode: bank.code,
    payoutAccountChangedAt: new Date(),
  };
}

/** The saved account of a professional or an organization, or null when none is saved yet. */
export function savedAccount(row: {
  payoutMethod: "BANK" | "TELEBIRR" | null;
  payoutAccountName: string | null;
  payoutAccountNumberMasked: string | null;
  payoutAccountNumberEncrypted: string | null;
  payoutBankName: string | null;
  payoutBankCode: string | null;
  payoutAccountChangedAt: Date | null;
}): PayoutAccount | null {
  if (
    !row.payoutMethod ||
    !row.payoutAccountName ||
    !row.payoutAccountNumberEncrypted ||
    !row.payoutAccountNumberMasked
  )
    return null;
  return {
    method: row.payoutMethod,
    accountName: row.payoutAccountName,
    accountNumberMasked: row.payoutAccountNumberMasked,
    accountNumberEncrypted: row.payoutAccountNumberEncrypted,
    bankName: row.payoutBankName,
    bankCode: row.payoutBankCode,
    changedAt: row.payoutAccountChangedAt,
  };
}

/** What the payee sees about their account: never the full number. */
export const publicAccount = (a: PayoutAccount | null) =>
  a && {
    method: a.method,
    accountName: a.accountName,
    accountNumberMasked: a.accountNumberMasked,
    bankName: a.bankName,
    bankCode: a.bankCode,
    // A payout to an account without a bank from the list can only be sent by hand
    fromList: !!a.bankCode,
  };

/** For the earnings pages: the rules the payee should see before asking. */
export async function payoutTerms() {
  const s = await getPayoutSettings();
  return {
    feePercent: s.feePercent,
    holdHours: s.holdHours,
    automatic: s.transfersEnabled && s.autoDailyLimitEtb > 0,
    autoDailyLimitEtb: s.transfersEnabled ? s.autoDailyLimitEtb : 0,
    accountChangeWaitHours: ACCOUNT_CHANGE_WAIT_HOURS,
  };
}

// ---------- Requesting ----------

export interface PayoutAccount {
  method: "BANK" | "TELEBIRR";
  accountName: string;
  accountNumberMasked: string;
  accountNumberEncrypted: string;
  bankName: string | null;
  bankCode: string | null;
  changedAt: Date | null;
}

/**
 * Reserve the amount and record the payout. Sent at once through Chapa when it is under the payee's daily
 * automatic limit; otherwise it waits for an admin.
 */
export async function requestPayout(
  p: Payee,
  amountEtb: number,
  account: PayoutAccount,
  minPayoutEtb: number,
) {
  const settings = await getPayoutSettings();
  if (amountEtb < minPayoutEtb)
    throw badRequest("The amount is below the minimum payout", "PAYOUT_TOO_SMALL", { min: minPayoutEtb });
  const fee = payoutFee(amountEtb, settings.feePercent);
  if (amountEtb - fee <= 0)
    throw badRequest("The amount does not cover the transfer fee", "PAYOUT_TOO_SMALL");
  const created = await db.transaction(async (tx) => {
    // Lock the ledger so two payouts cannot race past the balance check
    await tx.execute(sql`SELECT 1 FROM ${earningEntries} WHERE ${ownerWhere(p)} FOR UPDATE`);
    const bal = await payeeBalance(p, tx);
    if (bal.available < amountEtb)
      throw badRequest(
        bal.balance >= amountEtb
          ? "Part of this amount is still in the waiting period"
          : "The amount is more than your available balance",
        bal.balance >= amountEtb ? "PAYOUT_WAITING_PERIOD" : "INSUFFICIENT_BALANCE",
        { available: bal.available, waitingUntil: bal.waitingUntil },
      );
    const [row] = await tx
      .insert(payouts)
      .values({
        ...("professionalId" in p
          ? { professionalId: p.professionalId }
          : { organizationId: p.organizationId }),
        amount: amountEtb,
        currency: "ETB",
        method: account.method,
        accountName: account.accountName,
        accountNumberMasked: account.accountNumberMasked,
        accountNumberEncrypted: account.accountNumberEncrypted,
        bankName: account.bankName,
        bankCode: account.bankCode,
        feePercent: settings.feePercent,
        feeAmount: fee,
      })
      .returning();
    await tx.insert(earningEntries).values({
      ...("professionalId" in p
        ? { professionalId: p.professionalId }
        : { organizationId: p.organizationId }),
      payoutId: row!.id,
      type: "PAYOUT",
      amount: -amountEtb,
      currency: "ETB",
      description:
        fee > 0 ? `Payout request (transfer fee ${fee} ETB, ${settings.feePercent}%)` : "Payout request",
    });
    return row!;
  });
  if (await canSendAutomatically(created.id, account, settings)) {
    await db.update(payouts).set({ automatic: true }).where(eq(payouts.id, created.id));
    await sendPayout(created.id);
  }
  const [fresh] = await db.select().from(payouts).where(eq(payouts.id, created.id));
  return fresh!;
}

/** Under the daily limit, to an account that has not just changed, and Chapa transfers are on. */
async function canSendAutomatically(payoutId: string, account: PayoutAccount, s: PayoutSettings) {
  if (!s.transfersEnabled || s.autoDailyLimitEtb <= 0 || !account.bankCode) return false;
  if (!account.changedAt || Date.now() - account.changedAt.getTime() < ACCOUNT_CHANGE_WAIT_HOURS * HOUR)
    return false;
  const [p] = await db.select().from(payouts).where(eq(payouts.id, payoutId));
  if (!p) return false;
  const payee = p.professionalId
    ? eq(payouts.professionalId, p.professionalId)
    : eq(payouts.organizationId, p.organizationId!);
  // Today's automatic payouts (Addis day), not counting failed ones whose money came back
  const [today] = await db
    .select({ total: sql<number>`coalesce(sum(${payouts.amount}), 0)::int` })
    .from(payouts)
    .where(
      and(
        payee,
        eq(payouts.automatic, true),
        inArray(payouts.status, ["PROCESSING", "PAID"]),
        gte(payouts.createdAt, addisDayStart(new Date())),
      ),
    );
  return (today?.total ?? 0) + p.amount <= s.autoDailyLimitEtb;
}

// ---------- Sending and the result ----------

/**
 * Send an approved (or automatic) payout through Chapa. The payee receives the amount minus the fee.
 * A refusal returns the money to the balance at once.
 */
export async function sendPayout(payoutId: string, actorUserId?: string) {
  const reference = `po-${payoutId}`;
  // Only one sender wins: the row moves to PROCESSING before anything is sent
  const [p] = await db
    .update(payouts)
    .set({
      status: "PROCESSING",
      providerReference: reference,
      sentAt: new Date(),
      ...(actorUserId ? { decidedBy: actorUserId, decidedAt: new Date() } : {}),
    })
    .where(and(eq(payouts.id, payoutId), inArray(payouts.status, ["REQUESTED", "APPROVED"])))
    .returning();
  if (!p) throw badRequest("This payout cannot be sent", "PAYOUT_NOT_SENDABLE");
  if (!p.bankCode) {
    await failPayout(
      p.id,
      "The account has no bank from the list. Ask the payee to choose their bank again.",
    );
    return;
  }
  let result: { status: "SUCCESSFUL" | "FAILED" | "PENDING"; message?: string };
  try {
    result = await getPaymentProvider().transfer({
      reference,
      amount: p.amount - p.feeAmount,
      bankCode: p.bankCode,
      accountNumber: localNumber(decrypt(p.accountNumberEncrypted)),
      accountName: p.accountName,
    });
  } catch (err) {
    // Not known whether Chapa took it: keep PROCESSING; the sweep asks Chapa and settles it
    logger.warn({ payoutId, err: (err as Error).message }, "payout transfer error");
    return;
  }
  if (result.status === "FAILED")
    return failPayout(p.id, result.message ?? "Chapa did not accept the transfer");
  await reconcilePayout(p.id);
}

/** Ask Chapa how the transfer went, and settle the payout. */
export async function reconcilePayout(payoutId: string) {
  const [p] = await db.select().from(payouts).where(eq(payouts.id, payoutId));
  if (!p || p.status !== "PROCESSING" || !p.providerReference) return;
  let v: { status: "SUCCESSFUL" | "FAILED" | "PENDING"; message?: string };
  try {
    v = await getPaymentProvider().verifyTransfer(p.providerReference);
  } catch (err) {
    logger.warn({ payoutId, err: (err as Error).message }, "payout verify error");
    return;
  }
  if (v.status === "PENDING") return;
  if (v.status === "FAILED") return failPayout(p.id, v.message ?? "The transfer failed");
  const [paid] = await db
    .update(payouts)
    .set({ status: "PAID", paidAt: new Date() })
    .where(and(eq(payouts.id, p.id), eq(payouts.status, "PROCESSING")))
    .returning();
  if (paid) await tellPayee(paid, "payout_paid");
}

/** Chapa takes wallet numbers in the local form: +251911… is sent as 0911…. */
const localNumber = (n: string) => (/^\+251\d{9}$/.test(n) ? `0${n.slice(4)}` : n);

/** The transfer did not go through: the whole amount (fee included) goes back to the balance. */
export async function failPayout(payoutId: string, reason: string) {
  const done = await db.transaction(async (tx) => {
    const [p] = await tx
      .update(payouts)
      .set({ status: "FAILED", failureReason: reason.slice(0, 300) })
      .where(and(eq(payouts.id, payoutId), inArray(payouts.status, ["PROCESSING", "REQUESTED", "APPROVED"])))
      .returning();
    if (!p) return null;
    await tx.insert(earningEntries).values({
      professionalId: p.professionalId,
      organizationId: p.organizationId,
      payoutId: p.id,
      type: "ADJUSTMENT",
      amount: p.amount,
      currency: p.currency,
      description: "Payout failed",
    });
    return p;
  });
  if (done) await tellPayee(done, "payout_failed");
}

async function tellPayee(p: typeof payouts.$inferSelect, event: "payout_paid" | "payout_failed") {
  const [u] = p.organizationId
    ? await db
        .select({ userId: professionals.userId })
        .from(organizations)
        .innerJoin(professionals, eq(professionals.id, organizations.ownerProfessionalId))
        .where(eq(organizations.id, p.organizationId))
    : await db
        .select({ userId: professionals.userId })
        .from(professionals)
        .where(eq(professionals.id, p.professionalId!));
  if (u)
    await notify(
      u.userId,
      event,
      { amount: `${p.amount - p.feeAmount} ${p.currency}` },
      p.organizationId ? "/org/earnings" : "/pro/earnings",
    );
}

/** A Chapa payout webhook: never trusted alone, the transfer is verified with Chapa. */
export async function handlePayoutWebhook(reference: string) {
  const [p] = await db
    .select({ id: payouts.id })
    .from(payouts)
    .where(eq(payouts.providerReference, reference));
  if (p) await reconcilePayout(p.id);
  else logger.warn("payout webhook for unknown reference");
}

/** Every few minutes: settle transfers Chapa has answered, in case a webhook was missed. */
export async function sweepPayouts(now = new Date()) {
  const open = await db
    .select({ id: payouts.id, sentAt: payouts.sentAt })
    .from(payouts)
    .where(and(eq(payouts.status, "PROCESSING"), lt(payouts.sentAt, new Date(now.getTime() - 2 * 60_000))))
    .orderBy(desc(payouts.sentAt))
    .limit(50);
  for (const p of open) await reconcilePayout(p.id);
}

/** What the payee sees for each past payout. */
export const payoutColumns = {
  id: payouts.id,
  amount: payouts.amount,
  currency: payouts.currency,
  method: payouts.method,
  bankName: payouts.bankName,
  accountNumberMasked: payouts.accountNumberMasked,
  status: payouts.status,
  rejectReason: payouts.rejectReason,
  failureReason: payouts.failureReason,
  feeAmount: payouts.feeAmount,
  feePercent: payouts.feePercent,
  automatic: payouts.automatic,
  createdAt: payouts.createdAt,
  paidAt: payouts.paidAt,
};

/** Chapa account numbers arrive as digits; wallets may be 2519… or 09…. Compare them in the local form. */
const sameAccount = (a: string, b: string) => {
  const local = (n: string) => {
    const d = n.replace(/\D/g, "");
    return d.startsWith("251") && d.length === 12 ? `0${d.slice(3)}` : d;
  };
  return local(a) !== "" && local(a) === local(b);
};

/** How long after we sent a payout Chapa may still ask to approve it. */
const APPROVAL_WINDOW_MS = 60 * 60_000;

/**
 * Chapa's "URL verification": before sending a transfer, Chapa asks this server. We approve only a transfer
 * that is one of our own payouts being sent right now, with the same amount and account. Anything else
 * (a transfer started by someone else in the Chapa dashboard, a replay, a changed amount) is refused.
 */
export async function approveTransfer(body: unknown, now = new Date()) {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const reference = String(b.reference ?? "").slice(0, 100);
  const amount = Number(String(b.amount ?? "").replace(/,/g, ""));
  const accountNumber = String(b.account_number ?? "");
  const refuse = (why: string) => {
    logger.warn({ reference, why }, "chapa transfer approval refused");
    return { approved: false as const, reason: why };
  };
  if (!/^po-[0-9a-f-]{36}$/.test(reference)) return refuse("not one of our payouts");
  const [p] = await db.select().from(payouts).where(eq(payouts.providerReference, reference));
  if (!p) return refuse("unknown payout");
  if (p.status !== "PROCESSING") return refuse(`payout is ${p.status}`);
  if (!p.sentAt || now.getTime() - p.sentAt.getTime() > APPROVAL_WINDOW_MS) return refuse("too late");
  if (!Number.isFinite(amount) || Math.round(amount) !== p.amount - p.feeAmount)
    return refuse("amount differs");
  if (!sameAccount(accountNumber, decrypt(p.accountNumberEncrypted))) return refuse("account differs");
  logger.info({ payoutId: p.id }, "chapa transfer approved");
  return { approved: true as const, payoutId: p.id };
}

/** A session line's split for the earnings page (null for payouts, adjustments and old lines). */
export const ledgerSplit = (l: {
  grossAmount: number | null;
  commissionAmount: number | null;
  commissionPercent: number | null;
  packageSession: boolean | null;
}) =>
  l.grossAmount === null || l.commissionAmount === null
    ? null
    : {
        fee: l.grossAmount,
        commission: l.commissionAmount,
        commissionPercent: l.commissionPercent ?? 0,
        packageSession: !!l.packageSession,
      };
