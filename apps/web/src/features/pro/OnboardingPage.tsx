// Prompt 6: onboarding wizard (save and continue later). Also used as "Settings" after approval:
// changes to license or profession go back to admin review.
import {
  CITIES,
  type OnboardingInput,
  PROFESSIONAL_TYPES,
  SESSION_TYPES,
  type SessionType,
  phoneSchema,
} from "@healconnect/shared";
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  RadioGroup,
  Select,
  Spinner,
  Stepper,
  Switch,
  Textarea,
  FilterChips,
  useToast,
} from "@healconnect/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Plus, Trash2, Upload } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
import { type ProMe, saveSection, useProMe } from "./api";

const STEP_KEYS = [
  "personal",
  "type",
  "education",
  "license",
  "expertise",
  "bio",
  "fees",
  "schedule",
  "policies",
] as const;
type StepKey = (typeof STEP_KEYS)[number];
const MISSING_TO_STEP: Record<string, StepKey> = {
  personal: "personal",
  type: "type",
  education: "education",
  license: "license",
  id: "license",
  expertise: "expertise",
  bio: "bio",
  fees: "fees",
  schedule: "schedule",
};

export default function OnboardingPage() {
  const me = useProMe();
  const { t } = useTranslation();
  if (!me.data) return <Spinner label={t("common.loading")} className="py-24" />;
  return <Wizard me={me.data} />;
}

function Wizard({ me }: { me: ProMe }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const live = me.status === "APPROVED" || me.status === "SUSPENDED";
  const [step, setStep] = React.useState(() =>
    live ? 0 : Math.min(me.onboardingStep, STEP_KEYS.length - 1),
  );
  const [d, setD] = React.useState<OnboardingInput>(() => ({
    personal: {
      ...me.personal,
      title: me.personal.title ?? undefined,
      phone: me.personal.phone ?? undefined,
    },
    professionalType: me.professionalType,
    qualifications: me.qualifications.length
      ? me.qualifications
      : [{ degree: "", institution: "", year: new Date().getFullYear() - 5 }],
    license: me.license ?? { number: "", issuedBy: "" },
    specializations: me.specializations,
    languages: me.languages,
    yearsExperience: me.yearsExperience,
    bio: me.bio ?? "",
    fees: me.fees.length
      ? me.fees
      : [{ sessionType: "VIDEO", durationMinutes: 50, priceEtb: 800, priceUsd: 20 }],
    weeklyHours: me.weeklyHours,
    freeFollowUpDays: me.freeFollowUpDays,
    allowContactUnlock: me.allowContactUnlock,
    acceptsAbroad: me.acceptsAbroad,
    instantBooking: me.instantBooking,
    clinicAddress: me.clinicAddress ?? "",
    clinicPhone: me.clinicPhone ?? undefined,
  }));
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const key = STEP_KEYS[step]!;

  const sectionData = (): OnboardingInput => {
    switch (key) {
      case "personal":
        return { personal: d.personal };
      case "type":
        return { professionalType: d.professionalType };
      case "education":
        return { qualifications: d.qualifications?.filter((q) => q.degree && q.institution) };
      case "license":
        return d.license?.number ? { license: d.license } : {};
      case "expertise":
        return {
          specializations: d.specializations,
          languages: d.languages,
          yearsExperience: d.yearsExperience,
        };
      case "bio":
        return { bio: d.bio };
      case "fees":
        return { fees: d.fees };
      case "schedule":
        return { weeklyHours: d.weeklyHours };
      case "policies":
        return {
          freeFollowUpDays: d.freeFollowUpDays,
          allowContactUnlock: d.allowContactUnlock,
          acceptsAbroad: d.acceptsAbroad,
          instantBooking: d.instantBooking,
          clinicAddress: d.clinicAddress,
          ...(d.clinicPhone ? { clinicPhone: d.clinicPhone } : {}),
        };
    }
  };

  const validate = (): string | undefined => {
    if (
      key === "personal" &&
      (!d.personal?.fullName || !d.personal?.city || !phoneSchema.safeParse(d.personal?.phone ?? "").success)
    )
      return t("validation.phone");
    if (key === "bio" && (d.bio?.trim().length ?? 0) < 50) return t("pro.bioHint");
    return undefined;
  };

  const save = async (next: number | "later") => {
    const v = validate();
    if (v) return setError(v);
    setSaving(true);
    setError(undefined);
    try {
      const r = await saveSection(sectionData(), live ? undefined : step + 1);
      await qc.invalidateQueries({ queryKey: ["pro-me"] });
      if (r.needsReview) toast({ title: t("pro.changesSaved"), tone: "success" });
      else if (live) toast({ title: t("common.saved"), tone: "success" });
      if (next === "later") navigate("/");
      else setStep(next);
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(apiErrorMessage(t, e));
    } finally {
      setSaving(false);
    }
  };

  const submit = async () => {
    setSaving(true);
    setError(undefined);
    try {
      await saveSection(sectionData(), step + 1);
      await api.post("/pro/submit");
      await qc.invalidateQueries({ queryKey: ["pro-me"] });
      navigate("/pro", { replace: true });
    } catch (e) {
      setError(apiErrorMessage(t, e));
      await qc.invalidateQueries({ queryKey: ["pro-me"] });
    } finally {
      setSaving(false);
    }
  };

  const isLast = step === STEP_KEYS.length - 1;
  return (
    <div className={live ? "" : "hc-container max-w-3xl py-8"}>
      <h1 className="text-2xl font-bold text-navy">{live ? t("pro.settings") : t("pro.onboarding")}</h1>
      {me.status === "NEEDS_INFO" && me.rejectionReason && (
        <Alert tone="warning" title={t("pro.needsInfoTitle")} className="mt-4">
          {me.rejectionReason}
        </Alert>
      )}
      {me.status === "REJECTED" && (
        <Alert tone="danger" title={t("pro.rejectedTitle")} className="mt-4">
          {me.rejectionReason}
        </Alert>
      )}
      {live && (
        <Alert tone="info" className="mt-4">
          {t("pro.reviewNotice")}
        </Alert>
      )}

      <div className="mt-6">
        {live ? (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {STEP_KEYS.map((k, i) => (
              <button
                key={k}
                type="button"
                onClick={() => setStep(i)}
                className={`min-h-[40px] shrink-0 rounded-full border px-4 text-sm font-medium ${i === step ? "border-teal bg-teal text-white" : "border-line bg-surface"}`}
              >
                {t(`pro.steps.${k}`)}
              </button>
            ))}
          </div>
        ) : (
          <Stepper
            label={t("pro.onboarding")}
            steps={STEP_KEYS.map((k) => t(`pro.steps.${k}`))}
            current={step}
          />
        )}
      </div>

      <Card className="mt-6 space-y-5 sm:p-6">
        <h2 className="text-xl font-semibold text-navy">{t(`pro.steps.${key}`)}</h2>
        {error && <Alert tone="danger">{error}</Alert>}
        <StepBody k={key} d={d} setD={setD} me={me} />
        {isLast && !live && me.completeness.missing.length > 0 && (
          <Alert tone="warning" title={t("pro.missingTitle")}>
            <ul className="mt-1 flex flex-wrap gap-2">
              {[...new Set(me.completeness.missing.map((m) => MISSING_TO_STEP[m]!))].map((s) => (
                <li key={s}>
                  <button
                    type="button"
                    className="font-semibold underline"
                    onClick={() => setStep(STEP_KEYS.indexOf(s))}
                  >
                    {t(`pro.steps.${s}`)}
                  </button>
                </li>
              ))}
            </ul>
          </Alert>
        )}
      </Card>

      <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
        <div className="flex gap-2">
          {step > 0 && !live && (
            <Button variant="secondary" onClick={() => setStep(step - 1)}>
              {t("common.back")}
            </Button>
          )}
          {!live && (
            <Button variant="ghost" onClick={() => save("later")} disabled={saving}>
              {t("pro.saveLater")}
            </Button>
          )}
        </div>
        {live ? (
          <Button size="lg" loading={saving} onClick={() => save(step)}>
            {t("common.save")}
          </Button>
        ) : isLast ? (
          <Button size="lg" loading={saving} onClick={submit}>
            {t("pro.submitReview")}
          </Button>
        ) : (
          <Button size="lg" loading={saving} onClick={() => save(step + 1)}>
            {t("pro.saveContinue")}
          </Button>
        )}
      </div>
    </div>
  );
}

function StepBody({
  k,
  d,
  setD,
  me,
}: {
  k: StepKey;
  d: OnboardingInput;
  setD: React.Dispatch<React.SetStateAction<OnboardingInput>>;
  me: ProMe;
}) {
  const { t } = useTranslation();
  const specs = useQuery({
    queryKey: ["specializations"],
    queryFn: () => api.get<{ slug: string; name: string }[]>("/specializations"),
    staleTime: 300_000,
  });
  const p = d.personal ?? {};
  const setP = (patch: Partial<NonNullable<OnboardingInput["personal"]>>) =>
    setD((x) => ({ ...x, personal: { ...x.personal, ...patch } }));

  switch (k) {
    case "personal":
      return (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("account.name")} className="sm:col-span-2">
            <Input
              value={p.fullName ?? ""}
              onChange={(e) => setP({ fullName: e.target.value })}
              autoComplete="name"
            />
          </Field>
          <Field label={t("pro.titleLabel")} optionalLabel={t("common.optional")}>
            <Input value={p.title ?? ""} onChange={(e) => setP({ title: e.target.value })} maxLength={20} />
          </Field>
          <Field label={t("pro.gender")}>
            <Select
              value={p.gender ?? "FEMALE"}
              onChange={(e) => setP({ gender: e.target.value as "FEMALE" | "MALE" })}
            >
              <option value="FEMALE">{t("genders.FEMALE")}</option>
              <option value="MALE">{t("genders.MALE")}</option>
            </Select>
          </Field>
          <Field label={t("pro.city")}>
            <Select value={p.city ?? ""} onChange={(e) => setP({ city: e.target.value })}>
              {CITIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <Field label={t("pro.phone")} hint={t("auth.phoneHint")}>
            <Input
              type="tel"
              value={p.phone ?? ""}
              onChange={(e) => setP({ phone: e.target.value.replace(/\s/g, "") })}
            />
          </Field>
        </div>
      );
    case "type":
      return (
        <>
          <p className="text-ink-muted">{t("pro.typeHint")}</p>
          <RadioGroup
            layout="cards"
            aria-label={t("pro.steps.type")}
            value={d.professionalType}
            onValueChange={(v) =>
              setD((x) => ({ ...x, professionalType: v as (typeof PROFESSIONAL_TYPES)[number] }))
            }
            options={PROFESSIONAL_TYPES.map((v) => ({
              value: v,
              label: t(`types.${v}`),
              description: v === "PSYCHIATRIST" ? t("common.canPrescribe") : undefined,
            }))}
          />
        </>
      );
    case "education":
      return (
        <div className="space-y-4">
          {(d.qualifications ?? []).map((q, i) => (
            <div
              key={i}
              className="grid gap-3 rounded-card border border-line p-4 sm:grid-cols-[1fr_1fr_110px_auto]"
            >
              <Field label={t("pro.degree")}>
                <Input
                  value={q.degree}
                  onChange={(e) =>
                    setD((x) => ({
                      ...x,
                      qualifications: x.qualifications!.map((y, j) =>
                        j === i ? { ...y, degree: e.target.value } : y,
                      ),
                    }))
                  }
                />
              </Field>
              <Field label={t("pro.institution")}>
                <Input
                  value={q.institution}
                  onChange={(e) =>
                    setD((x) => ({
                      ...x,
                      qualifications: x.qualifications!.map((y, j) =>
                        j === i ? { ...y, institution: e.target.value } : y,
                      ),
                    }))
                  }
                />
              </Field>
              <Field label={t("pro.year")}>
                <Input
                  type="number"
                  inputMode="numeric"
                  value={q.year}
                  onChange={(e) =>
                    setD((x) => ({
                      ...x,
                      qualifications: x.qualifications!.map((y, j) =>
                        j === i ? { ...y, year: Number(e.target.value) } : y,
                      ),
                    }))
                  }
                />
              </Field>
              <Button
                variant="ghost"
                size="icon"
                className="self-end"
                aria-label={t("common.remove")}
                onClick={() =>
                  setD((x) => ({ ...x, qualifications: x.qualifications!.filter((_, j) => j !== i) }))
                }
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button
            variant="secondary"
            onClick={() =>
              setD((x) => ({
                ...x,
                qualifications: [...(x.qualifications ?? []), { degree: "", institution: "", year: 2015 }],
              }))
            }
          >
            <Plus className="h-4 w-4" aria-hidden />
            {t("pro.addQualification")}
          </Button>
          <UploadBox kind="DEGREE" label={t("pro.degree")} me={me} />
        </div>
      );
    case "license":
      return (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("pro.licenseNumber")}>
              <Input
                value={d.license?.number ?? ""}
                onChange={(e) => setD((x) => ({ ...x, license: { ...x.license!, number: e.target.value } }))}
              />
            </Field>
            <Field label={t("pro.issuedBy")}>
              <Input
                value={d.license?.issuedBy ?? ""}
                onChange={(e) =>
                  setD((x) => ({ ...x, license: { ...x.license!, issuedBy: e.target.value } }))
                }
              />
            </Field>
            <Field label={t("pro.expiresAt")} optionalLabel={t("common.optional")}>
              <Input
                type="date"
                value={d.license?.expiresAt ?? ""}
                onChange={(e) =>
                  setD((x) => ({ ...x, license: { ...x.license!, expiresAt: e.target.value || undefined } }))
                }
              />
            </Field>
          </div>
          <UploadBox kind="LICENSE" label={t("pro.uploadLicense")} me={me} />
          <UploadBox kind="ID_CARD" label={t("pro.uploadId")} me={me} />
        </div>
      );
    case "expertise":
      return (
        <div className="space-y-5">
          <fieldset>
            <legend className="hc-label mb-2">{t("profile.specializations")}</legend>
            <FilterChips
              label={t("profile.specializations")}
              selected={d.specializations ?? []}
              onToggle={(v) =>
                setD((x) => ({
                  ...x,
                  specializations: x.specializations?.includes(v)
                    ? x.specializations.filter((s) => s !== v)
                    : [...(x.specializations ?? []), v],
                }))
              }
              options={(specs.data ?? []).map((s) => ({ value: s.slug, label: s.name }))}
            />
          </fieldset>
          <fieldset>
            <legend className="hc-label mb-2">{t("profile.languages")}</legend>
            <FilterChips
              label={t("profile.languages")}
              selected={d.languages ?? []}
              onToggle={(v) =>
                setD((x) => ({
                  ...x,
                  languages: x.languages?.includes(v)
                    ? x.languages.filter((s) => s !== v)
                    : [...(x.languages ?? []), v],
                }))
              }
              options={["am", "om", "en", "ti", "so"].map((v) => ({ value: v, label: t(`languages.${v}`) }))}
            />
          </fieldset>
          <Field label={t("pro.yearsExperience")} className="max-w-[200px]">
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              max={60}
              value={d.yearsExperience ?? 0}
              onChange={(e) => setD((x) => ({ ...x, yearsExperience: Number(e.target.value) }))}
            />
          </Field>
        </div>
      );
    case "bio":
      return (
        <div className="space-y-4">
          <Field label={t("pro.bio")} hint={`${t("pro.bioHint")} (${d.bio?.length ?? 0}/1500)`}>
            <Textarea
              rows={7}
              maxLength={1500}
              value={d.bio ?? ""}
              onChange={(e) => setD((x) => ({ ...x, bio: e.target.value }))}
            />
          </Field>
          <UploadBox
            kind="PHOTO"
            label={t("pro.uploadPhoto")}
            me={me}
            accept="image/jpeg,image/png,image/webp"
          />
        </div>
      );
    case "fees":
      return <FeesEditor d={d} setD={setD} />;
    case "schedule":
      return (
        <WeeklyHoursEditor
          value={d.weeklyHours ?? []}
          onChange={(v) => setD((x) => ({ ...x, weeklyHours: v }))}
        />
      );
    case "policies":
      return (
        <div className="space-y-3">
          <Field label={t("pro.freeFollowUp")} hint={t("pro.freeFollowUpHint")} className="max-w-[220px]">
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              max={60}
              value={d.freeFollowUpDays ?? 0}
              onChange={(e) => setD((x) => ({ ...x, freeFollowUpDays: Number(e.target.value) }))}
            />
          </Field>
          <Switch
            checked={!!d.instantBooking}
            onCheckedChange={(v) => setD((x) => ({ ...x, instantBooking: v }))}
            label={t("pro.instant")}
            description={d.instantBooking ? t("pro.instantHint") : t("pro.manualHint")}
          />
          <Switch
            checked={!!d.acceptsAbroad}
            onCheckedChange={(v) => setD((x) => ({ ...x, acceptsAbroad: v }))}
            label={t("pro.acceptsAbroad")}
          />
          <Switch
            checked={!!d.allowContactUnlock}
            onCheckedChange={(v) => setD((x) => ({ ...x, allowContactUnlock: v }))}
            label={t("pro.contactUnlock")}
          />
          {d.fees?.some((f) => f.sessionType === "IN_PERSON") && (
            <div className="grid gap-4 pt-2 sm:grid-cols-2">
              <Field label={t("pro.clinicAddress")}>
                <Input
                  value={d.clinicAddress ?? ""}
                  onChange={(e) => setD((x) => ({ ...x, clinicAddress: e.target.value }))}
                />
              </Field>
              <Field label={t("pro.clinicPhone")}>
                <Input
                  type="tel"
                  value={d.clinicPhone ?? ""}
                  onChange={(e) =>
                    setD((x) => ({ ...x, clinicPhone: e.target.value.replace(/\s/g, "") || undefined }))
                  }
                />
              </Field>
            </div>
          )}
        </div>
      );
  }
}

function FeesEditor({
  d,
  setD,
}: {
  d: OnboardingInput;
  setD: React.Dispatch<React.SetStateAction<OnboardingInput>>;
}) {
  const { t } = useTranslation();
  const fees = d.fees ?? [];
  const update = (i: number, patch: Partial<(typeof fees)[number]>) =>
    setD((x) => ({ ...x, fees: x.fees!.map((f, j) => (j === i ? { ...f, ...patch } : f)) }));
  return (
    <div className="space-y-3">
      <p className="text-ink-muted">{t("pro.feesHint")}</p>
      {fees.map((f, i) => (
        <div
          key={i}
          className="grid grid-cols-2 gap-3 rounded-card border border-line p-4 sm:grid-cols-[1.3fr_1fr_1fr_1fr_auto]"
        >
          <Field label={t("booking.sessionType")}>
            <Select
              value={f.sessionType}
              onChange={(e) => update(i, { sessionType: e.target.value as SessionType })}
            >
              {SESSION_TYPES.map((s) => (
                <option key={s} value={s}>
                  {t(`sessionTypes.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("pro.duration")}>
            <Select
              value={f.durationMinutes}
              onChange={(e) => update(i, { durationMinutes: Number(e.target.value) })}
            >
              {[30, 50, 60, 90].map((m) => (
                <option key={m} value={m}>
                  {t("common.minutes", { count: m })}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("pro.priceEtb")}>
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              value={f.priceEtb}
              onChange={(e) => update(i, { priceEtb: Number(e.target.value) })}
            />
          </Field>
          <Field label={t("pro.priceUsd")}>
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              value={f.priceUsd}
              onChange={(e) => update(i, { priceUsd: Number(e.target.value) })}
            />
          </Field>
          <Button
            variant="ghost"
            size="icon"
            className="self-end"
            aria-label={t("common.remove")}
            onClick={() => setD((x) => ({ ...x, fees: x.fees!.filter((_, j) => j !== i) }))}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <Button
        variant="secondary"
        onClick={() =>
          setD((x) => ({
            ...x,
            fees: [...fees, { sessionType: "VOICE", durationMinutes: 50, priceEtb: 700, priceUsd: 18 }],
          }))
        }
      >
        <Plus className="h-4 w-4" aria-hidden />
        {t("pro.addFee")}
      </Button>
    </div>
  );
}

const hhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** A new block for a day: 09:00–12:00 on an empty day, otherwise starting where the day's last block ends. */
function nextBlock(blocks: { startTime: string; endTime: string }[]) {
  if (!blocks.length) return { startTime: "09:00", endTime: "12:00" };
  const lastEnd = Math.max(...blocks.map((b) => minutesOf(b.endTime)));
  const start = Math.min(Math.ceil(lastEnd / 30) * 30, 23 * 60);
  return { startTime: hhmm(start), endTime: hhmm(Math.min(start + 180, 23 * 60 + 30)) };
}

export function WeeklyHoursEditor({
  value,
  onChange,
}: {
  value: { weekday: number; startTime: string; endTime: string }[];
  onChange: (v: { weekday: number; startTime: string; endTime: string }[]) => void;
}) {
  const { t } = useTranslation();
  const days = t("pro.weekdays", { returnObjects: true }) as string[];
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <ul className="divide-y divide-line">
      {order.map((wd) => {
        const blocks = value.map((b, i) => ({ ...b, i })).filter((b) => b.weekday === wd);
        return (
          <li key={wd} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start">
            <span className="w-28 shrink-0 pt-2.5 font-medium text-navy">{days[wd]}</span>
            <div className="flex-1 space-y-2">
              {blocks.length === 0 && <p className="pt-2.5 text-sm text-ink-muted">{t("pro.noHours")}</p>}
              {blocks.map((b) => (
                <div key={b.i} className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                  <Input
                    type="time"
                    aria-label={t("pro.from")}
                    value={b.startTime}
                    step={1800}
                    onChange={(e) =>
                      onChange(value.map((x, j) => (j === b.i ? { ...x, startTime: e.target.value } : x)))
                    }
                    className="min-w-0 max-w-[140px] flex-1 px-2 text-sm sm:px-3 sm:text-base [&::-webkit-calendar-picker-indicator]:hidden sm:[&::-webkit-calendar-picker-indicator]:block"
                  />
                  <span className="text-ink-muted">–</span>
                  <Input
                    type="time"
                    aria-label={t("pro.to")}
                    value={b.endTime}
                    step={1800}
                    onChange={(e) =>
                      onChange(value.map((x, j) => (j === b.i ? { ...x, endTime: e.target.value } : x)))
                    }
                    className="min-w-0 max-w-[140px] flex-1 px-2 text-sm sm:px-3 sm:text-base [&::-webkit-calendar-picker-indicator]:hidden sm:[&::-webkit-calendar-picker-indicator]:block"
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="shrink-0"
                    aria-label={t("common.remove")}
                    onClick={() => onChange(value.filter((_, j) => j !== b.i))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onChange([...value, { weekday: wd, ...nextBlock(blocks) }])}
            >
              <Plus className="h-4 w-4" aria-hidden />
              {t("pro.addHours")}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

function UploadBox({
  kind,
  label,
  me,
  accept = "application/pdf,image/jpeg,image/png",
}: {
  kind: string;
  label: string;
  me: ProMe;
  accept?: string;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const existing = me.documents.filter((d) => d.kind === kind);
  const id = React.useId();
  return (
    <div className="rounded-card border border-dashed border-line bg-page p-4">
      <p className="font-medium text-navy">{label}</p>
      <p className="text-sm text-ink-muted">{t("pro.fileHint")}</p>
      {existing.map((d) => (
        <p key={d.id} className="mt-2 flex items-center gap-2 text-sm text-success">
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          {t("pro.uploaded")}: {d.fileName}
        </p>
      ))}
      {error && (
        <p className="mt-2 text-sm font-medium text-danger" role="alert">
          {error}
        </p>
      )}
      <label
        htmlFor={id}
        className="mt-3 inline-flex min-h-touch cursor-pointer items-center gap-2 rounded-[10px] border border-line bg-surface px-4 text-sm font-semibold text-navy hover:bg-teal-soft"
      >
        <Upload className="h-4 w-4" aria-hidden />
        {busy ? t("common.loading") : t("pro.upload")}
      </label>
      <input
        id={id}
        type="file"
        accept={accept}
        className="sr-only"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setBusy(true);
          setError(undefined);
          const form = new FormData();
          form.append("kind", kind);
          form.append("file", file);
          try {
            await api.upload("/pro/documents", form);
            await qc.invalidateQueries({ queryKey: ["pro-me"] });
          } catch (err) {
            setError(apiErrorMessage(t, err));
          } finally {
            setBusy(false);
            e.target.value = "";
          }
        }}
      />
    </div>
  );
}
