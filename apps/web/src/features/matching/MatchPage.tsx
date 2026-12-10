// FR-15 / Prompt 13: "Get matched". One question per screen, big options, progress bar.
// Safety: any sign of risk opens the crisis dialog first; results are still shown (never blocks booking).
import {
  CITIES,
  LANGUAGE_CODES,
  MAIN_CONCERNS,
  type MatchingAnswers,
  type ProfessionalCardDto,
  SESSION_TYPES,
  fmtMoney,
} from "@healconnect/shared";
import { Alert, Button, Card, ProfessionalCard, RadioGroup, Select, Spinner } from "@healconnect/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { HeartHandshake, Info } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useCrisis } from "../../components/crisis-context";
import { useAuth } from "../auth/auth-context";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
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
  const { t } = useTranslation();
  const currency = useCurrency();
  const openCrisis = useCrisis();
  const toCard = useProCardProps();
  useSeo(t("match.title"), t("match.intro"));
  const [step, setStep] = React.useState(-1);
  // Every question starts unanswered (SAF-03): nothing is chosen for the person, least of all the
  // self-harm question, and Next stays off until they pick.
  const [a, setA] = React.useState<Answers>({ currency });
  const { user } = useAuth();
  const isClient = user?.role === "CLIENT";
  const submit = useMutation({
    mutationFn: ({ answers, rerun }: { answers: MatchingAnswers; rerun?: boolean }) =>
      api.post<{ results: Result[]; showCrisis: boolean; recommendPsychiatrist: boolean }>(
        rerun ? "/matching?rerun=1" : "/matching",
        answers,
      ),
    onSuccess: (r, v) => {
      saveLocal(v.answers, isClient);
      // A fresh answer opens crisis help at once; showing the last result again only shows the banner
      if (r.showCrisis && !v.rerun) openCrisis();
    },
  });

  // The last result when the page opens (WEB-21): from the account for clients, from this tab otherwise.
  // It is run again for current availability, with "Start again" to answer afresh.
  const latest = useQuery({
    queryKey: ["matching-latest"],
    queryFn: () => api.get<{ answers: MatchingAnswers } | null>("/matching/latest"),
    enabled: isClient,
    staleTime: 0,
  });
  const loaded = React.useRef(false);
  React.useEffect(() => {
    if (loaded.current || (isClient && latest.isLoading)) return;
    const saved = isClient ? latest.data?.answers : readLocal();
    loaded.current = true;
    if (!saved) return;
    setA({ ...saved, currency: saved.currency ?? currency });
    submit.mutate({ answers: saved, rerun: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the saved answers are known
  }, [isClient, latest.isLoading, latest.data]);

  // Each new question gets focus on its heading, so screen readers read it and keyboards start there
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => {
    if (step >= 0) headingRef.current?.focus();
  }, [step]);

  // Questions; city only appears for in-person
  const questions: { key: keyof MatchingAnswers | "budget"; render: () => React.ReactNode }[] = [
    {
      key: "mainConcern",
      render: () => options({ k: "mainConcern", values: [...MAIN_CONCERNS], labels: "match.concerns" }),
    },
    {
      key: "duration",
      render: () =>
        options({ k: "duration", values: ["weeks", "months", "year_plus"], labels: "match.durations" }),
    },
    {
      key: "dailyLifeImpact",
      render: () =>
        options({ k: "dailyLifeImpact", values: ["little", "some", "a_lot"], labels: "match.impact" }),
    },
    {
      key: "thoughtsOfHarm",
      render: () =>
        options({ k: "thoughtsOfHarm", values: ["no", "sometimes", "often"], labels: "match.harm" }),
    },
    {
      key: "language",
      render: () => options({ k: "language", values: [...LANGUAGE_CODES], labels: "languages" }),
    },
    {
      key: "genderPreference",
      render: () => options({ k: "genderPreference", values: ["ANY", "FEMALE", "MALE"], labels: "genders" }),
    },
    {
      key: "sessionType",
      render: () =>
        options({
          k: "sessionType",
          values: [...SESSION_TYPES],
          labels: "sessionTypes",
          hints: "sessionTypeHints",
        }),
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
              label: t("match.budgets.mid", { amount: fmtMoney(n, currency) }),
            })),
            { value: currency === "ETB" ? "100000" : "2000", label: t("match.budgets.any") },
          ]}
        />
      ),
    },
    {
      key: "openToMedication",
      render: () =>
        options({ k: "openToMedication", values: ["yes", "no", "not_sure"], labels: "match.medication" }),
    },
  ];

  // A plain function, not a component: a component declared in here would be new on every render, so the
  // radio group would remount after each answer and focus would be lost (WEB-26)
  function options({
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

  if (submit.isPending || (isClient && latest.isLoading))
    return <Spinner label={t("common.loading")} className="py-32" />;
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
          <Button
            variant="secondary"
            size="lg"
            onClick={() => {
              submit.reset();
              setA({ currency });
              setStep(0);
            }}
          >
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
            aria-label={t("match.title")}
            aria-valuetext={t("match.progress", { current: step + 1, total: questions.length })}
            aria-valuemin={1}
            aria-valuemax={questions.length}
            aria-valuenow={step + 1}
          >
            <div
              className="h-2 rounded-full bg-teal transition-all"
              style={{ width: `${((step + 1) / questions.length) * 100}%` }}
            />
          </div>
          <h1 ref={headingRef} tabIndex={-1} className="mt-6 text-xl font-bold text-navy outline-none">
            {t(`match.q.${q!.key}`)}
          </h1>
          <div className="mt-4">{q!.render()}</div>
          {/* A failed submit says so, next to the button, with the answers kept (WEB-21) */}
          <div aria-live="assertive">
            {submit.isError && (
              <Alert tone="danger" className="mt-6">
                {apiErrorMessage(t, submit.error)}
              </Alert>
            )}
          </div>
          <div className="mt-6 flex gap-3">
            <Button variant="secondary" size="lg" onClick={() => setStep(step - 1)}>
              {t("common.back")}
            </Button>
            <Button
              size="lg"
              className="flex-1"
              disabled={!answered}
              onClick={() => (last ? submit.mutate({ answers: a as MatchingAnswers }) : setStep(step + 1))}
            >
              {last ? t("common.done") : t("common.next")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

// Visitors without an account keep their last answers in this tab only; it is cleared when the tab closes
const LOCAL_KEY = "hc-match-last";
function readLocal(): MatchingAnswers | null {
  try {
    const raw = sessionStorage.getItem(LOCAL_KEY);
    return raw ? (JSON.parse(raw) as MatchingAnswers) : null;
  } catch {
    return null;
  }
}
function saveLocal(answers: MatchingAnswers, isClient: boolean) {
  try {
    // Clients have them in their account; nothing extra is kept in the browser
    if (isClient) sessionStorage.removeItem(LOCAL_KEY);
    else sessionStorage.setItem(LOCAL_KEY, JSON.stringify(answers));
  } catch {
    /* storage unavailable */
  }
}
