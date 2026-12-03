// FR-15 / Prompt 13: "Get matched". One question per screen, big options, progress bar.
// Safety: any sign of risk opens the crisis dialog first; results are still shown (never blocks booking).
import { CITIES, type MatchingAnswers, type ProfessionalCardDto } from "@healconnect/shared";
import { Alert, Button, Card, ProfessionalCard, RadioGroup, Select, Spinner } from "@healconnect/ui";
import { useMutation } from "@tanstack/react-query";
import { HeartHandshake, Info } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useCrisis } from "../../components/crisis-context";
import { api } from "../../lib/api";
import { useSeo } from "../../lib/seo";
import { useCurrency, useProCardProps } from "../discovery/useProCard";

type Answers = Partial<MatchingAnswers>;
interface Result {
  professional: ProfessionalCardDto;
  score: number;
  reasons: string[];
}

const BUDGETS = { ETB: [600, 1000, 1500], USD: [15, 25, 40] } as const;

export default function MatchPage() {
  const { t, i18n } = useTranslation();
  const currency = useCurrency();
  const openCrisis = useCrisis();
  const toCard = useProCardProps();
  useSeo(t("match.title"), t("match.intro"));
  const [step, setStep] = React.useState(-1);
  const [a, setA] = React.useState<Answers>({
    currency,
    language: i18n.language === "en" ? "en" : i18n.language,
    genderPreference: "ANY",
    thoughtsOfHarm: "no",
  });
  const submit = useMutation({
    mutationFn: (answers: MatchingAnswers) =>
      api.post<{ results: Result[]; showCrisis: boolean; recommendPsychiatrist: boolean }>(
        "/matching",
        answers,
      ),
    onSuccess: (r) => r.showCrisis && openCrisis(),
  });

  // Questions; city only appears for in-person
  const questions: { key: keyof MatchingAnswers | "budget"; render: () => React.ReactNode }[] = [
    {
      key: "mainConcern",
      render: () => (
        <Options
          k="mainConcern"
          values={[
            "anxiety",
            "depression",
            "stress",
            "relationship",
            "trauma",
            "grief",
            "addiction",
            "sleep",
            "other",
          ]}
          labels="match.concerns"
        />
      ),
    },
    {
      key: "duration",
      render: () => (
        <Options k="duration" values={["weeks", "months", "year_plus"]} labels="match.durations" />
      ),
    },
    {
      key: "dailyLifeImpact",
      render: () => (
        <Options k="dailyLifeImpact" values={["little", "some", "a_lot"]} labels="match.impact" />
      ),
    },
    {
      key: "thoughtsOfHarm",
      render: () => <Options k="thoughtsOfHarm" values={["no", "sometimes", "often"]} labels="match.harm" />,
    },
    {
      key: "language",
      render: () => <Options k="language" values={["am", "om", "en", "ti", "so"]} labels="languages" />,
    },
    {
      key: "genderPreference",
      render: () => <Options k="genderPreference" values={["ANY", "FEMALE", "MALE"]} labels="genders" />,
    },
    {
      key: "sessionType",
      render: () => (
        <Options
          k="sessionType"
          values={["VIDEO", "VOICE", "CHAT", "PHONE", "IN_PERSON"]}
          labels="sessionTypes"
          hints="sessionTypeHints"
        />
      ),
    },
    ...(a.sessionType === "IN_PERSON"
      ? [
          {
            key: "city" as const,
            render: () => (
              <Select
                value={a.city ?? ""}
                onChange={(e) => setA({ ...a, city: e.target.value })}
                aria-label={t("match.q.city")}
              >
                <option value="">—</option>
                {CITIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            ),
          },
        ]
      : []),
    {
      key: "budget",
      render: () => (
        <RadioGroup
          layout="cards"
          aria-label={t("match.q.budget")}
          value={a.budgetMax ? String(a.budgetMax) : undefined}
          onValueChange={(v) => setA({ ...a, budgetMax: Number(v) })}
          options={[
            ...BUDGETS[currency].map((n) => ({
              value: String(n),
              label: t("match.budgets.mid", { amount: currency === "ETB" ? `${n} ETB` : `$${n}` }),
            })),
            { value: currency === "ETB" ? "100000" : "2000", label: t("match.budgets.any") },
          ]}
        />
      ),
    },
    {
      key: "openToMedication",
      render: () => (
        <Options k="openToMedication" values={["yes", "no", "not_sure"]} labels="match.medication" />
      ),
    },
  ];

  function Options({
    k,
    values,
    labels,
    hints,
  }: {
    k: keyof MatchingAnswers;
    values: string[];
    labels: string;
    hints?: string;
  }) {
    return (
      <RadioGroup
        layout="cards"
        aria-label={t(`match.q.${k}`)}
        value={(a[k] as string | undefined) ?? undefined}
        onValueChange={(v) => {
          setA((prev) => ({ ...prev, [k]: v }));
          // Risk answer: show crisis help right away (FR-15, FR-25). The flow continues afterwards.
          if (k === "thoughtsOfHarm" && v !== "no") openCrisis();
        }}
        options={values.map((v) => ({
          value: v,
          label: t(`${labels}.${v}`),
          description: hints ? t(`${hints}.${v}`) : undefined,
        }))}
      />
    );
  }

  const q = questions[step];
  const answered = q
    ? q.key === "budget"
      ? !!a.budgetMax
      : q.key === "city"
        ? !!a.city
        : a[q.key as keyof MatchingAnswers] !== undefined
    : false;
  const last = step === questions.length - 1;

  if (submit.isPending) return <Spinner label={t("common.loading")} className="py-32" />;
  if (submit.data) {
    const r = submit.data;
    return (
      <div className="hc-container max-w-3xl py-8">
        {r.showCrisis && (
          <Alert tone="danger" icon={HeartHandshake} className="mb-4" title={t("match.crisisFirst")}>
            <button type="button" className="font-semibold underline" onClick={openCrisis}>
              {t("crisis.button")}
            </button>
          </Alert>
        )}
        <h1 className="text-2xl font-bold text-navy">{t("match.resultsTitle")}</h1>
        <p className="mt-1 text-ink-muted">{t("match.resultsBody")}</p>
        {r.recommendPsychiatrist && (
          <Alert tone="info" icon={Info} className="mt-4">
            {t("match.psychiatristNote")}
          </Alert>
        )}
        {r.results.length === 0 ? (
          <Card className="mt-6">{t("match.noResults")}</Card>
        ) : (
          <ul className="mt-6 space-y-4">
            {r.results.map((x) => (
              <li key={x.professional.id}>
                <ProfessionalCard {...toCard(x.professional, a.currency ?? currency)} />
                <p className="mt-2 px-1 text-sm text-ink-muted">
                  <span className="font-semibold text-teal-dark">{t("match.why")}:</span>{" "}
                  {x.reasons.map((reason) => t(`match.reasons.${reason}`)).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link to="/find">{t("match.browseAll")}</Link>
          </Button>
          <Button variant="secondary" size="lg" onClick={() => (submit.reset(), setStep(0))}>
            {t("match.redo")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="hc-container max-w-xl py-8">
      {step < 0 ? (
        <Card className="p-8 text-center">
          <HeartHandshake className="mx-auto h-12 w-12 text-teal" aria-hidden />
          <h1 className="mt-4 text-2xl font-bold text-navy">{t("match.title")}</h1>
          <p className="mt-2 text-ink-muted">{t("match.intro")}</p>
          <Button size="lg" className="mt-6" onClick={() => setStep(0)}>
            {t("match.start")}
          </Button>
        </Card>
      ) : (
        <>
          <div className="mb-1 flex justify-between text-sm text-ink-muted">
            <span>{t("match.progress", { current: step + 1, total: questions.length })}</span>
          </div>
          <div
            className="h-2 rounded-full bg-line"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={questions.length}
            aria-valuenow={step + 1}
          >
            <div
              className="h-2 rounded-full bg-teal transition-all"
              style={{ width: `${((step + 1) / questions.length) * 100}%` }}
            />
          </div>
          <h1 className="mt-6 text-xl font-bold text-navy">{t(`match.q.${q!.key}`)}</h1>
          <div className="mt-4">{q!.render()}</div>
          <div className="mt-6 flex gap-3">
            <Button variant="secondary" size="lg" onClick={() => setStep(step - 1)}>
              {t("common.back")}
            </Button>
            <Button
              size="lg"
              className="flex-1"
              disabled={!answered}
              onClick={() => (last ? submit.mutate(a as MatchingAnswers) : setStep(step + 1))}
            >
              {last ? t("common.done") : t("common.next")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
