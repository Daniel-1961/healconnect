// Payouts, shared by the professional's and the organization's earnings pages: the saved account (bank or
// wallet from Chapa's list), the payout dialog with the transfer fee spelled out, and the payout history.
import {
  type LedgerSplitDto,
  type PayoutAccountDto,
  type PayoutBankDto,
  type PayoutDto,
  type PayoutTermsDto,
  TIMEZONE_ADDIS,
  type WithdrawDto,
} from "@healconnect/shared";
import {
  Alert,
  Button,
  Dialog,
  Field,
  Input,
  PhoneInput,
  Select,
  StatusBadge,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";

export const usePayoutBanks = (enabled = true) =>
  useQuery({
    queryKey: ["payout-banks"],
    queryFn: () => api.get<PayoutBankDto[]>("/payout-banks"),
    staleTime: 60 * 60_000,
    enabled,
  });

/** The fee rounded to whole birr, never more than the amount (the same rule as the API). */
export const payoutFee = (amount: number, percent: number) =>
  Math.min(amount, Math.max(0, Math.round((amount * percent) / 100)));

/** "telebirr •••• 3344 · Abebe Kebede" */
export function AccountSummary({ account }: { account: PayoutAccountDto }) {
  const { t } = useTranslation();
  return (
    <div className="text-sm">
      <p className="font-semibold text-navy">{account.accountName}</p>
      <p className="text-ink-muted">
        {account.bankName ?? (account.method === "BANK" ? t("pro.bank") : "telebirr")}{" "}
        {account.accountNumberMasked}
      </p>
      {!account.fromList && <p className="mt-1 text-xs text-warning">{t("payouts.chooseBankAgain")}</p>}
    </div>
  );
}

/** Balance card text: what can be withdrawn now and what is still waiting. */
export function WithdrawSummary({ w, terms }: { w: WithdrawDto; terms: PayoutTermsDto }) {
  const { t } = useTranslation();
  const fmt = useFormat(TIMEZONE_ADDIS);
  return (
    <div className="mt-2 space-y-0.5 text-sm text-white/80">
      <p>{t("payouts.availableNow", { amount: fmt.money(w.available, "ETB") })}</p>
      {w.waiting > 0 && (
        <p>
          {t("payouts.waiting", {
            amount: fmt.money(w.waiting, "ETB"),
            date: w.waitingUntil ? fmt.dateTime(w.waitingUntil) : "",
          })}
        </p>
      )}
      {terms.holdHours > 0 && (
        <p className="text-xs text-white/65">{t("payouts.holdNote", { hours: terms.holdHours })}</p>
      )}
    </div>
  );
}

/** Choose a bank or wallet from Chapa's list and enter the account. */
export function AccountDialog({
  open,
  onOpenChange,
  path,
  onSaved,
  nameHint,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  path: string;
  onSaved: () => void;
  nameHint?: string;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const banks = usePayoutBanks(open);
  const [bankCode, setBankCode] = React.useState("");
  const [accountName, setAccountName] = React.useState("");
  const [accountNumber, setAccountNumber] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const bank = banks.data?.find((b) => b.code === bankCode);
  const save = useMutation({
    mutationFn: () =>
      api.put(path, { bankCode, accountName: accountName.trim(), accountNumber: accountNumber.trim() }),
    onSuccess: () => {
      onOpenChange(false);
      setBankCode("");
      setAccountName("");
      setAccountNumber("");
      onSaved();
      toast({ title: t("common.saved"), tone: "success" });
    },
  });
  const wallets = banks.data?.filter((b) => b.isMobileMoney) ?? [];
  const others = banks.data?.filter((b) => !b.isMobileMoney) ?? [];
  const submit = () => {
    const e: Record<string, string> = {};
    if (!bankCode) e.bank = t("validation.required");
    if (accountName.trim().length < 2) e.name = t("validation.minChars", { min: 2 });
    const digits = accountNumber.replace(/\D/g, "");
    if (bank && !bank.isMobileMoney && (digits.length < 6 || /[^\d\s-]/.test(accountNumber)))
      e.number = t("payouts.digitsOnly");
    if (bank?.isMobileMoney && digits.length < 9) e.number = t("validation.phone");
    setErrors(e);
    if (!Object.keys(e).length) save.mutate();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!save.isPending) {
          save.reset();
          setErrors({});
          onOpenChange(o);
        }
      }}
      title={t("payouts.accountTitle")}
      closeLabel={t("common.close")}
    >
      <form
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="text-sm text-ink-muted">{t("payouts.accountHint")}</p>
        {banks.isError ? (
          <Alert tone="danger">{apiErrorMessage(t, banks.error)}</Alert>
        ) : (
          <Field label={t("payouts.bankOrWallet")} error={errors.bank}>
            <Select
              value={bankCode}
              disabled={banks.isLoading}
              onChange={(e) => {
                setBankCode(e.target.value);
                setAccountNumber("");
              }}
            >
              <option value="">{banks.isLoading ? t("common.loading") : t("payouts.chooseBank")}</option>
              {wallets.length > 0 && (
                <optgroup label={t("payouts.wallets")}>
                  {wallets.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {others.length > 0 && (
                <optgroup label={t("payouts.banks")}>
                  {others.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </Select>
          </Field>
        )}
        <Field
          label={t("payouts.accountName")}
          hint={nameHint ?? t("pro.accountNameHint")}
          error={errors.name}
        >
          <Input value={accountName} maxLength={100} onChange={(e) => setAccountName(e.target.value)} />
        </Field>
        {bank && (
          <Field
            label={
              bank.isMobileMoney ? t("payouts.walletNumber", { name: bank.name }) : t("pro.accountNumber")
            }
            hint={
              !bank.isMobileMoney && bank.accountLength
                ? t("payouts.accountLength", { digits: bank.accountLength })
                : undefined
            }
            error={errors.number}
          >
            {bank.isMobileMoney ? (
              <PhoneInput value={accountNumber} onValueChange={setAccountNumber} />
            ) : (
              <Input
                value={accountNumber}
                inputMode="numeric"
                maxLength={40}
                onChange={(e) => setAccountNumber(e.target.value)}
              />
            )}
          </Field>
        )}
        <p className="text-xs text-ink-muted">{t("payouts.changeWait", { hours: 48 })}</p>
        {save.isError && <Alert tone="danger">{apiErrorMessage(t, save.error)}</Alert>}
        <Button type="submit" block loading={save.isPending}>
          {t("common.save")}
        </Button>
      </form>
    </Dialog>
  );
}

/** Ask for a payout: the amount, then a clear breakdown of the fee and what arrives, then confirm. */
export function PayoutDialog({
  open,
  onOpenChange,
  path,
  available,
  minPayoutEtb,
  terms,
  account,
  onDone,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  path: string;
  available: number;
  minPayoutEtb: number;
  terms: PayoutTermsDto;
  account: PayoutAccountDto;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormat(TIMEZONE_ADDIS);
  const toast = useToast();
  const [amount, setAmount] = React.useState("");
  const [confirming, setConfirming] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const send = useMutation({
    mutationFn: (amountEtb: number) => api.post<{ status: string }>(path, { amountEtb }),
    onSuccess: (r) => {
      onOpenChange(false);
      setAmount("");
      setConfirming(false);
      onDone();
      toast({ title: t(`payouts.done.${r.status}`, { defaultValue: t("pro.payoutSent") }), tone: "success" });
    },
  });
  const n = Number(amount);
  const valid = Number.isInteger(n) && n >= minPayoutEtb && n <= available;
  const fee = valid ? payoutFee(n, terms.feePercent) : 0;
  const range = { min: fmt.money(minPayoutEtb, "ETB"), max: fmt.money(available, "ETB") };
  const money = (v: number) => fmt.money(v, "ETB");
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!send.isPending) {
          send.reset();
          setError(undefined);
          setConfirming(false);
          onOpenChange(o);
        }
      }}
      title={confirming ? t("pro.payoutConfirmTitle") : t("pro.requestPayout")}
      closeLabel={t("common.close")}
    >
      {confirming ? (
        <div className="space-y-4">
          <Breakdown amount={n} fee={fee} percent={terms.feePercent} />
          <div className="border border-line px-4 py-3">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
              {t("payouts.sendTo")}
            </p>
            <AccountSummary account={account} />
          </div>
          <p className="text-sm text-ink-muted">
            {terms.automatic && account.fromList
              ? t("payouts.autoNote", { amount: money(terms.autoDailyLimitEtb) })
              : t("payouts.manualNote")}
          </p>
          {send.isError && <Alert tone="danger">{apiErrorMessage(t, send.error)}</Alert>}
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button block loading={send.isPending} onClick={() => send.mutate(n)}>
              {t("payouts.confirm", { amount: money(n - fee) })}
            </Button>
            <Button block variant="secondary" disabled={send.isPending} onClick={() => setConfirming(false)}>
              {t("common.back")}
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return setError(t("pro.amountRange", range));
            setError(undefined);
            setConfirming(true);
          }}
        >
          <Field label={t("pro.amountToWithdraw")} hint={t("pro.amountRangeHint", range)} error={error}>
            <Input
              type="number"
              inputMode="numeric"
              min={minPayoutEtb}
              max={available}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          {valid ? (
            <Breakdown amount={n} fee={fee} percent={terms.feePercent} />
          ) : (
            <p className="text-sm text-ink-muted">
              {terms.feePercent > 0
                ? t("payouts.feeIntro", { percent: terms.feePercent })
                : t("payouts.noFee")}
            </p>
          )}
          <Button type="submit" block>
            {t("pro.checkDetails")}
          </Button>
        </form>
      )}
    </Dialog>
  );
}

function Breakdown({ amount, fee, percent }: { amount: number; fee: number; percent: number }) {
  const { t } = useTranslation();
  const fmt = useFormat(TIMEZONE_ADDIS);
  const money = (v: number) => fmt.money(v, "ETB");
  return (
    <dl className="divide-y divide-line border border-line text-sm">
      <div className="flex justify-between gap-3 px-4 py-2">
        <dt className="text-ink-muted">{t("payouts.fromBalance")}</dt>
        <dd className="font-medium tabular-nums text-ink">{money(amount)}</dd>
      </div>
      <div className="flex justify-between gap-3 px-4 py-2">
        <dt className="text-ink-muted">{t("payouts.fee", { percent })}</dt>
        <dd className="font-medium tabular-nums text-ink">{fee > 0 ? `− ${money(fee)}` : money(0)}</dd>
      </div>
      <div className="flex justify-between gap-3 bg-page/70 px-4 py-2">
        <dt className="font-semibold text-navy">{t("payouts.youReceive")}</dt>
        <dd className="font-bold tabular-nums text-navy">{money(amount - fee)}</dd>
      </div>
    </dl>
  );
}

/** Past payouts, with the fee, what arrived, and why one failed or was not approved. */
export function PayoutHistory({ payouts }: { payouts: PayoutDto[] }) {
  const { t } = useTranslation();
  const fmt = useFormat(TIMEZONE_ADDIS);
  if (payouts.length === 0) return <p className="text-sm text-ink-muted">{t("pro.payoutsEmpty")}</p>;
  return (
    <ul className="divide-y divide-line">
      {payouts.map((p) => (
        <li key={p.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
          <span className="min-w-0">
            <span className="font-semibold text-navy">{fmt.money(p.amount, p.currency)}</span> ·{" "}
            <span className="text-sm text-ink">
              {p.bankName ?? (p.method === "BANK" ? t("pro.bank") : "telebirr")} {p.accountNumberMasked}
            </span>
            {p.feeAmount > 0 && (
              <span className="block text-xs text-ink-muted">
                {t("payouts.feeLine", {
                  fee: fmt.money(p.feeAmount, p.currency),
                  percent: p.feePercent,
                  received: fmt.money(p.amount - p.feeAmount, p.currency),
                })}
              </span>
            )}
            <span className="block text-xs text-ink-muted">
              {p.status === "PAID" && p.paidAt
                ? t("pro.paidOn", { date: fmt.date(p.paidAt) })
                : fmt.date(p.createdAt)}
            </span>
            {p.status === "REJECTED" && p.rejectReason && (
              <span className="mt-0.5 block text-xs text-danger">
                {t("pro.payoutRejected", { reason: p.rejectReason })}
              </span>
            )}
            {p.status === "FAILED" && (
              <span className="mt-0.5 block text-xs text-danger">
                {t("payouts.failed", { reason: p.failureReason ?? "" })}
              </span>
            )}
          </span>
          <StatusBadge family="payout" status={p.status} t={t} />
        </li>
      ))}
    </ul>
  );
}

/** "Session fee 1,000 − HealConnect commission (15%) 150" under a session line; the line's amount is the share. */
export function SplitNote({ split, currency }: { split: LedgerSplitDto | null; currency: string }) {
  const { t } = useTranslation();
  const fmt = useFormat(TIMEZONE_ADDIS);
  if (!split) return null;
  const neg = split.fee < 0; // a refund reversal: the same split, taken back
  return (
    <span className="block text-xs text-ink-muted">
      {t(neg ? "payouts.splitBack" : "payouts.splitLine", {
        fee: fmt.money(Math.abs(split.fee), currency),
        percent: split.commissionPercent,
        commission: fmt.money(Math.abs(split.commission), currency),
      })}
      {split.packageSession && ` · ${t("payouts.splitPackage")}`}
    </span>
  );
}
