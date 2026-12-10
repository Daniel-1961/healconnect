// Prompt 6: onboarding wizard (save and continue later). Also used as "Settings" after approval:
// changes to license or profession go back to admin review.
// PRO-11, PRO-17, PRO-20: errors under their fields with the rule stated, focus on the first one, the step in
// the URL, saved steps clickable, uploads checked first with progress, View and Remove.
// PRO-16, PRO-15, PRO-14: Settings saves every changed section at once and warns before leaving unsaved ones.
import {
  CITIES,
  LANGUAGE_CODES,
  MAX_UPLOAD_BYTES,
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
  ConfirmDialog,
  Field,
  FilterChips,
  Input,
  PhoneInput,
  RadioGroup,
  Select,
  Spinner,
  Stepper,
  Switch,
  Textarea,
  useToast,
} from "@healconnect/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Plus, Trash2, Upload } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { LoadError } from "../../components/Query";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
import { useOpenSigned } from "../../lib/openSigned";
import { useSeo } from "../../lib/seo";
import { useUnsavedChanges } from "../../lib/useUnsavedChanges";
import { uploadWithProgress } from "../../lib/upload";
import { type ProMe, saveSection, useProMe } from "./api";
import { ProHeaderBar } from "./ProLayout";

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
// After approval, working hours live on the Availability page only: one editor (PRO-15)
const SETTINGS_KEYS = STEP_KEYS.filter((k) => k !== "schedule");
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
type Errors = Record<string, string>;
type Hours = { weekday: number; startTime: string; endTime: string }[];

export default function OnboardingPage() {
  const me = useProMe();
  const { t } = useTranslation();
  if (!me.data)
    return me.isError ? (
      <LoadError headingLevel={1} onRetry={me.refetch} />
    ) : (
      <Spinner label={t("common.loading")} className="py-24" />
    );
  return <Wizard me={me.data} />;
}

function initialData(me: ProMe): OnboardingInput {
  return {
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
  };
}

/** What each section sends to the server. */
function sectionData(key: StepKey, d: OnboardingInput): OnboardingInput {
  switch (key) {
    case "personal":
      return { personal: d.personal };
    case "type":
      return { professionalType: d.professionalType };
    case "education":
      return { qualifications: d.qualifications?.filter((q) => q.degree.trim() || q.institution.trim()) };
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
      // The clinic address belongs with the in-person price (PRO-14)
      return {
        fees: d.fees,
        clinicAddress: d.clinicAddress,
        ...(d.clinicPhone ? { clinicPhone: d.clinicPhone } : {}),
      };
    case "schedule":
      return { weeklyHours: d.weeklyHours };
    case "policies":
      return {
        freeFollowUpDays: d.freeFollowUpDays,
        allowContactUnlock: d.allowContactUnlock,
        acceptsAbroad: d.acceptsAbroad,
        instantBooking: d.instantBooking,
      };
  }
}

/** Working hours that cannot be saved: end before start, or overlapping another block that day. */
export function hoursProblems(hours: Hours, t: (k: string, o?: Record<string, unknown>) => string) {
  const days = t("pro.weekdays", { returnObjects: true }) as unknown as string[];
  const errors: Record<number, string> = {};
  hours.forEach((h, i) => {
    if (h.startTime >= h.endTime) errors[i] = t("pro.hoursOrder");
  });
  for (const wd of [0, 1, 2, 3, 4, 5, 6]) {
    const day = hours.map((h, i) => ({ ...h, i })).filter((h) => h.weekday === wd && h.startTime < h.endTime);
    for (const a of day)
      for (const b of day)
        if (a.i !== b.i && a.startTime < b.endTime && b.startTime < a.endTime)
          errors[a.i] ??= t("pro.hoursOverlap", { day: days[wd] });
  }
  return errors;
}

function validateSection(
  key: StepKey,
  d: OnboardingInput,
  t: (k: string, o?: Record<string, unknown>) => string,
): Errors {
  const e: Errors = {};
  const thisYear = new Date().getFullYear();
  switch (key) {
    case "personal": {
      const p = d.personal ?? {};
      if ((p.fullName?.trim().length ?? 0) < 2) e["personal.fullName"] = t("validation.minChars", { min: 2 });
      if (!p.city) e["personal.city"] = t("validation.required");
      if (!phoneSchema.safeParse(p.phone ?? "").success) e["personal.phone"] = t("validation.phone");
      break;
    }
    case "education":
      (d.qualifications ?? []).forEach((q, i) => {
        if (!q.degree.trim() && !q.institution.trim()) return; // an empty row is dropped
        if (q.degree.trim().length < 2)
          e[`qualifications.${i}.degree`] = t("validation.minChars", { min: 2 });
        if (q.institution.trim().length < 2)
          e[`qualifications.${i}.institution`] = t("validation.minChars", { min: 2 });
        if (!(q.year >= 1960 && q.year <= thisYear))
          e[`qualifications.${i}.year`] = t("pro.yearRange", { max: thisYear });
      });
      break;
    case "license": {
      const l = d.license;
      if (l && (l.number.trim() || l.issuedBy.trim())) {
        if (l.number.trim().length < 3) e["license.number"] = t("validation.minChars", { min: 3 });
        if (l.issuedBy.trim().length < 2) e["license.issuedBy"] = t("validation.minChars", { min: 2 });
      }
      break;
    }
    case "expertise":
      if (!((d.yearsExperience ?? 0) >= 0 && (d.yearsExperience ?? 0) <= 60))
        e.yearsExperience = t("validation.required");
      break;
    case "bio": {
      const n = d.bio?.trim().length ?? 0;
      if (n < 50) e.bio = t("pro.bioRule", { count: n });
      break;
    }
    case "fees": {
      const seen = new Set<string>();
      (d.fees ?? []).forEach((f, i) => {
        if (!(f.priceEtb >= 1 && f.priceEtb <= 100000)) e[`fees.${i}.priceEtb`] = t("pro.feeEtbRequired");
        if (!(f.priceUsd >= 0 && f.priceUsd <= 2000)) e[`fees.${i}.priceUsd`] = t("validation.required");
        const k = `${f.sessionType}-${f.durationMinutes}`;
        if (seen.has(k)) e[`fees.${i}.sessionType`] = t("pro.duplicateFee");
        seen.add(k);
      });
      if (d.fees?.some((f) => f.sessionType === "IN_PERSON") && (d.clinicAddress?.trim().length ?? 0) < 5)
        e.clinicAddress = t("pro.clinicRequired");
      if (d.clinicPhone && !phoneSchema.safeParse(d.clinicPhone).success)
        e.clinicPhone = t("validation.phone");
      break;
    }
    case "schedule":
      for (const [i, msg] of Object.entries(hoursProblems(d.weeklyHours ?? [], t)))
        e[`weeklyHours.${i}`] = msg;
      break;
    case "policies":
      if (!((d.freeFollowUpDays ?? 0) >= 0 && (d.freeFollowUpDays ?? 0) <= 60))
        e.freeFollowUpDays = t("validation.required");
      break;
  }
  return e;
}

/** The step to open: the URL's, else (returning applicants) the first one that needs attention. */
function startStep(me: ProMe, fromUrl: string | null, live: boolean): StepKey {
  const keys: readonly StepKey[] = live ? SETTINGS_KEYS : STEP_KEYS;
  const asked = keys.find((k) => k === fromUrl);
  if (asked) return asked;
  if (live) return "personal";
  const missing = me.completeness.missing.map((m) => MISSING_TO_STEP[m]).filter(Boolean) as StepKey[];
  if ((me.status === "NEEDS_INFO" || me.status === "REJECTED") && missing.length)
    return STEP_KEYS.find((k) => missing.includes(k))!;
  return STEP_KEYS[Math.min(me.onboardingStep, STEP_KEYS.length - 1)]!;
}

function Wizard({ me }: { me: ProMe }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const live = me.status === "APPROVED" || me.status === "SUSPENDED";
  useSeo(live ? t("pro.settings") : t("pro.onboarding"));
  const keys: readonly StepKey[] = live ? SETTINGS_KEYS : STEP_KEYS;
  const key = startStep(me, params.get("step"), live);
  const step = keys.indexOf(key);
  const goTo = (k: StepKey) => {
    setParams({ step: k }, { replace: !live });
    window.scrollTo({ top: 0 });
  };

  const [saved, setSaved] = React.useState<OnboardingInput>(() => initialData(me));
  const [d, setD] = React.useState<OnboardingInput>(saved);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const [errors, setErrors] = React.useState<Errors>({});
  const [confirmNoFees, setConfirmNoFees] = React.useState(false);
  const cardRef = React.useRef<HTMLDivElement>(null);

  const dirtyKeys = keys.filter(
    (k) => JSON.stringify(sectionData(k, d)) !== JSON.stringify(sectionData(k, saved)),
  );
  const guard = useUnsavedChanges(live && dirtyKeys.length > 0);

  // Show errors and move focus to the first marked field (PRO-11)
  const showErrors = (e: Errors) => {
    setErrors(e);
    requestAnimationFrame(() =>
      cardRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
    );
  };

  const save = async (next: StepKey | "later") => {
    const e = validateSection(key, d, t);
    if (Object.keys(e).length) return showErrors(e);
    setSaving(true);
    setError(undefined);
    setErrors({});
    try {
      await saveSection(sectionData(key, d), step + 1);
      setSaved((s) => ({ ...s, ...sectionData(key, d) }));
      await qc.invalidateQueries({ queryKey: ["pro-me"] });
      if (next === "later") navigate("/");
      else goTo(next);
    } catch (err) {
      setError(apiErrorMessage(t, err));
    } finally {
      setSaving(false);
    }
  };

  /** Settings: every changed section in one request; the first section with a problem opens (PRO-16). */
  const saveAll = async (confirmed = false) => {
    for (const k of dirtyKeys) {
      const e = validateSection(k, d, t);
      if (Object.keys(e).length) {
        if (k !== key) goTo(k);
        return showErrors(e);
      }
    }
    if (!confirmed && dirtyKeys.includes("fees") && !d.fees?.length) return setConfirmNoFees(true);
    setConfirmNoFees(false);
    setSaving(true);
    setError(undefined);
    setErrors({});
    try {
      const data = Object.assign({}, ...dirtyKeys.map((k) => sectionData(k, d))) as OnboardingInput;
      const r = await saveSection(data);
      setSaved(d);
      await qc.invalidateQueries({ queryKey: ["pro-me"] });
      toast({ title: r.needsReview ? t("pro.changesSaved") : t("common.saved"), tone: "success" });
    } catch (err) {
      setError(apiErrorMessage(t, err));
    } finally {
      setSaving(false);
    }
  };

  const submit = async () => {
    const e = validateSection(key, d, t);
    if (Object.keys(e).length) return showErrors(e);
    setSaving(true);
    setError(undefined);
    try {
      await saveSection(sectionData(key, d), step + 1);
      await api.post("/pro/submit");
      await qc.invalidateQueries({ queryKey: ["pro-me"] });
      navigate("/pro", { replace: true });
    } catch (err) {
      setError(apiErrorMessage(t, err));
      await qc.invalidateQueries({ queryKey: ["pro-me"] });
    } finally {
      setSaving(false);
    }
  };

  const isLast = step === keys.length - 1;
  const furthest = Math.max(me.onboardingStep, step);
  const label = (k: StepKey) => t(`pro.steps.${k}`);
  return (
    <div className={live ? "space-y-6" : "hc-container max-w-3xl py-8"}>
      {live ? (
        <ProHeaderBar title={t("pro.settings")} />
      ) : (
        <h1 className="text-2xl font-bold text-navy">{t("pro.onboarding")}</h1>
      )}
      {me.status === "NEEDS_INFO" && me.rejectionReason && (
        <Alert tone="warning" title={t("pro.needsInfoTitle")} className={live ? "" : "mt-4"}>
          {me.rejectionReason}
        </Alert>
      )}
      {me.status === "REJECTED" && (
        <Alert tone="danger" title={t("pro.rejectedTitle")} className={live ? "" : "mt-4"}>
          {me.rejectionReason}
        </Alert>
      )}
      {live && <Alert tone="info">{t("pro.reviewNotice")}</Alert>}

      <div className={live ? "" : "mt-6"}>
        {live ? (
          <nav aria-label={t("pro.settings")} className="flex gap-2 overflow-x-auto pb-1">
            {keys.map((k) => {
              const dirty = dirtyKeys.includes(k);
              return (
                <button
                  key={k}
                  type="button"
                  aria-current={k === key ? "page" : undefined}
                  onClick={() => {
                    setErrors({});
                    goTo(k);
                  }}
                  className={`inline-flex min-h-touch shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors ${k === key ? "border-teal bg-teal text-on-teal" : "border-line-strong bg-surface hover:border-teal/50"}`}
                >
                  {label(k)}
                  {dirty && (
                    <>
                      <span className="h-2 w-2 rounded-full bg-warning" aria-hidden />
                      <span className="sr-only">({t("pro.unsavedMark")})</span>
                    </>
                  )}
                </button>
              );
            })}
          </nav>
        ) : (
          <Stepper
            label={t("pro.onboarding")}
            steps={keys.map(label)}
            current={step}
            canSelect={(i) => i <= furthest}
            onSelect={(i) => {
              setErrors({});
              goTo(keys[i]!);
            }}
          />
        )}
      </div>

      <div ref={cardRef} className={live ? "" : "mt-6"}>
        <Card className={live ? "space-y-5 rounded-none p-5 sm:p-6" : "space-y-5 sm:p-6"}>
          <h2 className="text-xl font-semibold text-navy">{label(key)}</h2>
          {error && <Alert tone="danger">{error}</Alert>}
          {Object.keys(errors).length > 0 && <Alert tone="danger">{t("pro.fixErrors")}</Alert>}
          <StepBody k={key} d={d} setD={setD} me={me} errors={errors} live={live} />
          {isLast && !live && me.completeness.missing.length > 0 && (
            <Alert tone="warning" title={t("pro.missingTitle")}>
              <ul className="mt-1 flex flex-wrap gap-2">
                {[...new Set(me.completeness.missing.map((m) => MISSING_TO_STEP[m]!))].map((s) => (
                  <li key={s}>
                    <button
                      type="button"
                      className="min-h-touch font-semibold underline"
                      onClick={() => goTo(s)}
                    >
                      {label(s)}
                    </button>
                  </li>
                ))}
              </ul>
            </Alert>
          )}
        </Card>
      </div>

      {live && dirtyKeys.length > 0 && (
        <p className="mt-4 text-sm font-medium text-warning" role="status">
          {t("pro.unsavedList", { list: dirtyKeys.map(label).join(", ") })}
        </p>
      )}

      <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
        <div className="flex gap-2">
          {step > 0 && !live && (
            <Button variant="secondary" onClick={() => goTo(keys[step - 1]!)}>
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
          <Button
            size="lg"
            className="rounded-full"
            loading={saving}
            disabled={!dirtyKeys.length}
            onClick={() => void saveAll()}
          >
            {t("pro.saveAll")}
          </Button>
        ) : isLast ? (
          <Button size="lg" loading={saving} onClick={submit}>
            {t("pro.submitReview")}
          </Button>
        ) : (
          <Button size="lg" loading={saving} onClick={() => save(keys[step + 1]!)}>
            {t("pro.saveContinue")}
          </Button>
        )}
      </div>
      {guard}
      <ConfirmDialog
        open={confirmNoFees}
        onOpenChange={setConfirmNoFees}
        title={t("pro.noFeesTitle")}
        description={t("pro.noFeesBody")}
        confirmLabel={t("pro.saveAnyway")}
        cancelLabel={t("common.back")}
        closeLabel={t("common.close")}
        onConfirm={() => void saveAll(true)}
      />
    </div>
  );
}

function StepBody({
  k,
  d,
  setD,
  me,
  errors,
  live,
}: {
  k: StepKey;
  d: OnboardingInput;
  setD: React.Dispatch<React.SetStateAction<OnboardingInput>>;
  me: ProMe;
  errors: Errors;
  live: boolean;
}) {
  const { t, i18n } = useTranslation();
  const specs = useQuery({
    queryKey: ["specializations", i18n.language],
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
          <Field label={t("account.name")} className="sm:col-span-2" error={errors["personal.fullName"]}>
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
          <Field label={t("pro.city")} error={errors["personal.city"]}>
            <Select value={p.city ?? ""} onChange={(e) => setP({ city: e.target.value })}>
              <option value="" disabled>
                {t("common.choose")}
              </option>
              {CITIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <Field label={t("pro.phone")} hint={t("auth.phoneHint")} error={errors["personal.phone"]}>
            <PhoneInput value={p.phone ?? ""} onValueChange={(v) => setP({ phone: v })} />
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
              <Field label={t("pro.degree")} error={errors[`qualifications.${i}.degree`]}>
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
              <Field label={t("pro.institution")} error={errors[`qualifications.${i}.institution`]}>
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
              <Field label={t("pro.year")} error={errors[`qualifications.${i}.year`]}>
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
                aria-label={`${t("common.remove")}: ${q.degree || t("pro.degree")}`}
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
          <UploadBox kind="DEGREE" label={t("pro.degree")} hint={t("pro.degreeHint")} me={me} live={live} />
        </div>
      );
    case "license":
      return (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("pro.licenseNumber")} error={errors["license.number"]}>
              <Input
                value={d.license?.number ?? ""}
                onChange={(e) => setD((x) => ({ ...x, license: { ...x.license!, number: e.target.value } }))}
              />
            </Field>
            <Field label={t("pro.issuedBy")} error={errors["license.issuedBy"]}>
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
          <UploadBox
            kind="LICENSE"
            label={t("pro.uploadLicense")}
            hint={t("pro.licenseHint")}
            me={me}
            live={live}
          />
          <UploadBox kind="ID_CARD" label={t("pro.uploadId")} hint={t("pro.idHint")} me={me} live={live} />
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
              options={LANGUAGE_CODES.map((v) => ({ value: v, label: t(`languages.${v}`) }))}
            />
          </fieldset>
          <Field label={t("pro.yearsExperience")} className="max-w-[200px]" error={errors.yearsExperience}>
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
          <Field
            label={t("pro.bio")}
            hint={`${t("pro.bioHint")} ${t("pro.bioRule", { count: d.bio?.trim().length ?? 0 })}`}
            error={errors.bio}
          >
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
            hint={t("pro.photoHint")}
            me={me}
            live={live}
            accept="image/jpeg,image/png,image/webp"
          />
        </div>
      );
    case "fees":
      return <FeesEditor d={d} setD={setD} errors={errors} />;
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
          <Field
            label={t("pro.freeFollowUp")}
            hint={t("pro.freeFollowUpHint")}
            className="max-w-[220px]"
            error={errors.freeFollowUpDays}
          >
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
          {live && (
            <p className="text-sm text-ink-muted">
              {t("pro.hoursElsewhere")}{" "}
              <Link to="/pro/availability" className="font-semibold text-teal">
                {t("pro.openAvailability")}
              </Link>
            </p>
          )}
        </div>
      );
  }
}

/** The first session type and length without a price yet (PRO-14) */
function nextFee(fees: NonNullable<OnboardingInput["fees"]>) {
  const used = new Set(fees.map((f) => `${f.sessionType}-${f.durationMinutes}`));
  for (const durationMinutes of [50, 60, 30, 90])
    for (const sessionType of SESSION_TYPES)
      if (!used.has(`${sessionType}-${durationMinutes}`)) {
        const like = fees.find((f) => f.durationMinutes === durationMinutes) ?? fees[0];
        return {
          sessionType,
          durationMinutes,
          priceEtb: like?.priceEtb ?? 800,
          priceUsd: like?.priceUsd ?? 20,
        };
      }
  return null;
}

function FeesEditor({
  d,
  setD,
  errors,
}: {
  d: OnboardingInput;
  setD: React.Dispatch<React.SetStateAction<OnboardingInput>>;
  errors: Errors;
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
          <Field label={t("booking.sessionType")} error={errors[`fees.${i}.sessionType`]}>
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
          <Field label={t("pro.priceEtb")} error={errors[`fees.${i}.priceEtb`]}>
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              value={f.priceEtb || ""}
              onChange={(e) => update(i, { priceEtb: Number(e.target.value) })}
            />
          </Field>
          <Field label={t("pro.priceUsd")} error={errors[`fees.${i}.priceUsd`]}>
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
            aria-label={`${t("common.remove")}: ${t(`sessionTypes.${f.sessionType}`)}, ${t("common.minutes", { count: f.durationMinutes })}`}
            onClick={() => setD((x) => ({ ...x, fees: x.fees!.filter((_, j) => j !== i) }))}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
      {nextFee(fees) && (
        <Button
          variant="secondary"
          onClick={() =>
            setD((x) => {
              const next = nextFee(x.fees ?? []);
              return next ? { ...x, fees: [...(x.fees ?? []), next] } : x;
            })
          }
        >
          <Plus className="h-4 w-4" aria-hidden />
          {t("pro.addFee")}
        </Button>
      )}
      {(fees.some((f) => f.sessionType === "IN_PERSON") || errors.clinicAddress) && (
        <div className="grid gap-4 pt-2 sm:grid-cols-2">
          <Field label={t("pro.clinicAddress")} error={errors.clinicAddress}>
            <Input
              value={d.clinicAddress ?? ""}
              maxLength={200}
              onChange={(e) => setD((x) => ({ ...x, clinicAddress: e.target.value }))}
            />
          </Field>
          <Field label={t("pro.clinicPhone")} optionalLabel={t("common.optional")} error={errors.clinicPhone}>
            <PhoneInput
              value={d.clinicPhone ?? ""}
              onValueChange={(v) => setD((x) => ({ ...x, clinicPhone: v || undefined }))}
            />
          </Field>
        </div>
      )}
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
  const problems = hoursProblems(value, t);
  return (
    <>
      <p className="text-sm text-ink-muted">{t("common.addisTime")}</p>
      <ul className="divide-y divide-line">
        {order.map((wd) => {
          const blocks = value.map((b, i) => ({ ...b, i })).filter((b) => b.weekday === wd);
          return (
            <li key={wd} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start">
              <span className="w-28 shrink-0 pt-2.5 font-medium text-navy">{days[wd]}</span>
              <div className="flex-1 space-y-2">
                {blocks.length === 0 && <p className="pt-2.5 text-sm text-ink-muted">{t("pro.noHours")}</p>}
                {blocks.map((b) => (
                  <div key={b.i}>
                    <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                      <Input
                        type="time"
                        aria-label={`${days[wd]}, ${t("pro.from")}`}
                        aria-invalid={problems[b.i] ? true : undefined}
                        aria-describedby={problems[b.i] ? `hours-${b.i}-error` : undefined}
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
                        aria-label={`${days[wd]}, ${t("pro.to")}`}
                        aria-invalid={problems[b.i] ? true : undefined}
                        aria-describedby={problems[b.i] ? `hours-${b.i}-error` : undefined}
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
                        aria-label={`${t("common.remove")}: ${days[wd]} ${b.startTime}–${b.endTime}`}
                        onClick={() => onChange(value.filter((_, j) => j !== b.i))}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    {problems[b.i] && (
                      <p id={`hours-${b.i}-error`} className="mt-1 text-sm font-medium text-danger">
                        {problems[b.i]}
                      </p>
                    )}
                  </div>
                ))}
              </div>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`${t("pro.addHours")}: ${days[wd]}`}
                onClick={() => onChange([...value, { weekday: wd, ...nextBlock(blocks) }])}
              >
                <Plus className="h-4 w-4" aria-hidden />
                {t("pro.addHours")}
              </Button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function UploadBox({
  kind,
  label,
  hint,
  me,
  live,
  accept = "application/pdf,image/jpeg,image/png",
}: {
  kind: string;
  label: string;
  hint: string;
  me: ProMe;
  live: boolean;
  accept?: string;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const openSigned = useOpenSigned();
  const [progress, setProgress] = React.useState<number | null>(null);
  const [error, setError] = React.useState<string>();
  const [removing, setRemoving] = React.useState<ProMe["documents"][number] | null>(null);
  const [removeBusy, setRemoveBusy] = React.useState(false);
  const [removeError, setRemoveError] = React.useState<string | null>(null);
  const existing = me.documents.filter((d) => d.kind === kind);
  const id = React.useId();
  const types = accept.split(",");
  // A live profile keeps its license and ID: they are replaced by uploading a new file
  const removable = kind === "DEGREE" || kind === "PHOTO" || (!live && me.status !== "PENDING_REVIEW");
  const busy = progress !== null;

  const onFile = async (file: File) => {
    setError(undefined);
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    const byExt: Record<string, string> = {
      pdf: "application/pdf",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
    };
    const type = file.type || byExt[ext] || "";
    if (!types.includes(type)) return setError(t("docs.wrongType"));
    if (file.size > MAX_UPLOAD_BYTES) return setError(t("docs.tooBig"));
    const form = new FormData();
    form.append("kind", kind);
    form.append("file", file);
    setProgress(0);
    try {
      await uploadWithProgress("/pro/documents", form, setProgress);
      await qc.invalidateQueries({ queryKey: ["pro-me"] });
    } catch (err) {
      setError(apiErrorMessage(t, err));
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="rounded-card border border-dashed border-line bg-page p-4">
      <p className="font-medium text-navy">{label}</p>
      <p className="text-sm text-ink-muted" id={`${id}-hint`}>
        {hint}
      </p>
      {existing.length > 0 && (
        <ul className="mt-2 space-y-1">
          {existing.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 text-sm">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden />
              <span className="min-w-0 truncate text-ink">
                {t("pro.uploaded")}: {d.fileName}
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void openSigned(`/pro/documents/${d.id}/url`)}
                aria-label={`${t("docs.view")}: ${d.fileName}`}
              >
                {t("docs.view")}
              </Button>
              {removable && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-danger hover:bg-danger-soft"
                  aria-label={`${t("common.remove")}: ${d.fileName}`}
                  onClick={() => {
                    setRemoveError(null);
                    setRemoving(d);
                  }}
                >
                  {t("common.remove")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="mt-2 text-sm font-medium text-danger" role="alert">
          {error}
        </p>
      )}
      {busy ? (
        <div className="mt-3 space-y-1" role="status">
          <p className="text-sm text-ink-muted">{t("docs.uploading", { percent: progress })}</p>
          <div
            className="h-2 overflow-hidden rounded-full bg-line"
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress ?? 0}
          >
            <div className="h-full rounded-full bg-teal" style={{ width: `${progress ?? 0}%` }} />
          </div>
        </div>
      ) : (
        <label
          htmlFor={id}
          className="mt-3 inline-flex min-h-touch cursor-pointer items-center gap-2 rounded-control border border-line-strong bg-surface px-4 text-sm font-semibold text-navy hover:bg-teal-soft focus-within:ring-2 focus-within:ring-teal"
        >
          <Upload className="h-4 w-4" aria-hidden />
          {existing.length && kind !== "DEGREE" ? t("pro.replaceFile") : t("pro.upload")}
          <input
            id={id}
            type="file"
            accept={accept}
            className="sr-only"
            aria-describedby={`${id}-hint`}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void onFile(file);
            }}
          />
        </label>
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t("pro.removeDocTitle", { name: removing?.fileName ?? "" })}
        description={t("pro.removeDocBody")}
        confirmLabel={t("common.remove")}
        cancelLabel={t("common.back")}
        closeLabel={t("common.close")}
        tone="danger"
        loading={removeBusy}
        error={removeError}
        onConfirm={async () => {
          if (!removing) return;
          setRemoveBusy(true);
          setRemoveError(null);
          try {
            await api.delete(`/pro/documents/${removing.id}`);
            await qc.invalidateQueries({ queryKey: ["pro-me"] });
            setRemoving(null);
            toast({ title: t("pro.removedDoc"), tone: "success" });
          } catch (err) {
            setRemoveError(apiErrorMessage(t, err));
          } finally {
            setRemoveBusy(false);
          }
        }}
      />
    </div>
  );
}
