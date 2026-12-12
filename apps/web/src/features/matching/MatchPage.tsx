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
import { Alert, Button, ProfessionalCard, RadioGroup, Select, Spinner } from "@healconnect/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  BadgeCheck,
  Check,
  EyeOff,
  HeartHandshake,
  Info,
  MessageSquareLock,
  RotateCcw,
  Sparkles,
} from "lucide-react";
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

const FULL_WIDTH = "w-full px-4 sm:px-6 lg:px-10 xl:px-14";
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
      render: () =>
        options({
          k: "mainConcern",
          values: [...MAIN_CONCERNS],
          labels: "match.concerns",
          columns: 2,
        }),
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
          columns: 2,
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
    columns = 1,
  }: {
    k: keyof MatchingAnswers;
    values: string[];
    labels: string;
    hints?: string;
    columns?: 1 | 2;
  }) {
    return (
      <RadioGroup
        layout="cards"
        aria-label={t(`match.q.${k}`)}
        value={(a[k] as string | undefined) ?? undefined}
        className={
          columns === 2 ? "grid gap-3 sm:grid-cols-2 [&>button]:rounded-none" : "[&>button]:rounded-none"
        }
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
      <div>
        <section className="relative overflow-hidden bg-inverse text-inverse-fg">
          <svg
            viewBox="0 0 1440 200"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <polygon points="0,200 420,65 960,170 1440,40 1440,200" className="fill-teal/15" />
          </svg>
          <div className={`relative py-8 sm:py-10 ${FULL_WIDTH}`}>
            <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl">
                <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-[#7AD3C8]">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden />
                  {t("nav.getMatched")}
                </p>
                <h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  {t("match.resultsTitle")}
                </h1>
                <p className="mt-1.5 text-sm text-white/80 sm:text-base">{t("match.resultsBody")}</p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-3">
                <Button
                  variant="secondary"
                  size="lg"
                  className="rounded-full border-white/25 bg-white/10 text-white hover:bg-white/20"
                  onClick={() => {
                    submit.reset();
                    setA({ currency });
                    setStep(0);
                  }}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden />
                  {t("match.redo")}
                </Button>
                <Button asChild size="lg" className="rounded-full">
                  <Link to="/find">{t("match.browseAll")}</Link>
                </Button>
              </div>
            </div>
          </div>
        </section>

        <div className={`py-8 ${FULL_WIDTH}`}>
          {r.showCrisis && (
            <Alert
              tone="danger"
              icon={HeartHandshake}
              className="mb-5 rounded-none"
              title={t("match.crisisFirst")}
            >
              <button type="button" className="font-semibold underline" onClick={openCrisis}>
                {t("crisis.button")}
              </button>
            </Alert>
          )}
          {r.recommendPsychiatrist && (
            <Alert tone="info" icon={Info} className="mb-6 rounded-none">
              {t("match.psychiatristNote")}
            </Alert>
          )}

          {r.results.length === 0 ? (
            <div className="border border-line bg-surface p-8 text-center shadow-soft">
              <p className="text-base text-ink-muted">{t("match.noResults")}</p>
              <div className="mt-5 flex justify-center gap-3">
                <Button asChild className="rounded-full">
                  <Link to="/find">{t("match.browseAll")}</Link>
                </Button>
              </div>
            </div>
          ) : (
            <ul className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
              {r.results.map((x) => (
                <li key={x.professional.id} className="flex flex-col">
                  <div className="flex-1">
                    <ProfessionalCard {...toCard(x.professional, a.currency ?? currency)} />
                  </div>
                  <div className="border border-t-0 border-line bg-surface px-4 py-3 text-xs">
                    <p className="font-bold uppercase tracking-wider text-teal-dark">{t("match.why")}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {x.reasons.map((reason) => (
                        <span
                          key={reason}
                          className="inline-flex items-center border border-line bg-page px-2 py-0.5 text-ink"
                        >
                          {t(`match.reasons.${reason}`)}
                        </span>
                      ))}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  }

  const trust = [
    { icon: BadgeCheck, title: t("home.trust1"), body: t("home.trust1Body") },
    { icon: EyeOff, title: t("home.trust2"), body: t("home.trust2Body") },
    { icon: MessageSquareLock, title: t("home.trust3"), body: t("home.trust3Body") },
  ];

  if (step < 0) {
    return (
      <div>
        <section className="relative overflow-hidden bg-inverse text-inverse-fg">
          <svg
            viewBox="0 0 1440 280"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <polygon points="0,280 420,90 960,210 1440,55 1440,280" className="fill-teal/15" />
            <polygon points="0,280 280,175 760,255 1220,120 1440,185 1440,280" className="fill-white/5" />
          </svg>
          <div className={`relative py-12 sm:py-16 lg:py-20 ${FULL_WIDTH}`}>
            <div className="grid gap-8 lg:grid-cols-[1.25fr_1fr] lg:items-center">
              <div>
                <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold uppercase tracking-wider text-white/90">
                  <HeartHandshake className="h-3.5 w-3.5 text-[#38B2AC]" aria-hidden />
                  {t("nav.getMatched")}
                </span>
                <h1 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-5xl">
                  {t("match.title")}
                </h1>
                <p className="mt-3 max-w-2xl text-base leading-relaxed text-white/80 sm:text-lg">
                  {t("match.intro")}
                </p>
                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <Button size="lg" className="rounded-full px-8" onClick={() => setStep(0)}>
                    {t("match.start")}
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    asChild
                    variant="secondary"
                    size="lg"
                    className="rounded-full border-white/25 bg-white/10 text-white hover:bg-white/20"
                  >
                    <Link to="/find">{t("match.browseAll")}</Link>
                  </Button>
                </div>
              </div>

              <div className="border border-white/15 bg-white/5 p-6 backdrop-blur-sm">
                <ul className="space-y-4">
                  {trust.map((item) => (
                    <li key={item.title} className="flex items-start gap-3.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-teal/25 text-[#7AD3C8]">
                        <item.icon className="h-4 w-4" aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white">{item.title}</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-white/75">{item.body}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className={`py-8 sm:py-10 ${FULL_WIDTH}`}>
          <div className="grid gap-5 md:grid-cols-3">
            <div className="border border-line border-t-2 border-t-teal bg-surface p-5 shadow-soft">
              <p className="text-xs font-bold uppercase tracking-wider text-teal-dark">01</p>
              <h2 className="mt-1 text-base font-bold text-navy">{t("match.q.mainConcern")}</h2>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {(["anxiety", "depression", "stress", "trauma"] as const).map((c) => (
                  <span
                    key={c}
                    className="border border-line bg-page px-2.5 py-1 text-xs font-medium text-ink"
                  >
                    {t(`match.concerns.${c}`)}
                  </span>
                ))}
              </div>
            </div>

            <div className="border border-line border-t-2 border-t-teal bg-surface p-5 shadow-soft">
              <p className="text-xs font-bold uppercase tracking-wider text-teal-dark">02</p>
              <h2 className="mt-1 text-base font-bold text-navy">{t("match.q.sessionType")}</h2>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {SESSION_TYPES.map((s) => (
                  <span
                    key={s}
                    className="border border-line bg-page px-2.5 py-1 text-xs font-medium text-ink"
                  >
                    {t(`sessionTypes.${s}`)}
                  </span>
                ))}
              </div>
            </div>

            <div className="border border-line border-t-2 border-t-teal bg-surface p-5 shadow-soft">
              <p className="text-xs font-bold uppercase tracking-wider text-teal-dark">03</p>
              <h2 className="mt-1 text-base font-bold text-navy">{t("match.q.budget")}</h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">{t("match.resultsBody")}</p>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="w-full lg:-mb-10 lg:grid lg:min-h-[calc(100vh-4rem)] lg:grid-cols-[296px_1fr]">
      {/* Desktop dark step outline rail */}
      <aside className="hidden border-r border-white/10 bg-[#243E54] text-white dark:bg-[#162330] lg:block">
        <div className="sticky top-16 flex h-[calc(100vh-4rem)] flex-col justify-between overflow-y-auto p-6">
          <div className="space-y-5">
            <div className="border-b border-white/15 pb-4">
              <p className="text-[11px] font-bold uppercase tracking-widest text-[#7AD3C8]">
                {t("nav.getMatched")}
              </p>
              <h2 className="mt-1 text-lg font-bold text-white">{t("match.title")}</h2>
            </div>

            <ol className="space-y-1.5">
              {questions.map((item, idx) => {
                const done = idx < step;
                const current = idx === step;
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      disabled={!done}
                      onClick={() => done && setStep(idx)}
                      className={`flex w-full items-center gap-3 rounded-sm px-3 py-2 text-left text-xs transition-colors ${
                        current
                          ? "bg-teal font-semibold text-white shadow-sm"
                          : done
                            ? "text-white/90 hover:bg-white/10"
                            : "cursor-default text-white/45"
                      }`}
                    >
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                          current
                            ? "bg-white text-teal-dark"
                            : done
                              ? "bg-teal/40 text-white"
                              : "border border-white/25 text-white/50"
                        }`}
                      >
                        {done ? <Check className="h-3 w-3" aria-hidden /> : idx + 1}
                      </span>
                      <span className="line-clamp-2 leading-snug">{t(`match.q.${item.key}`)}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="mt-6 border-t border-white/15 pt-4 text-xs text-white/75">
            <p className="flex items-center gap-2 font-semibold text-white">
              <EyeOff className="h-4 w-4 text-[#7AD3C8]" aria-hidden />
              {t("home.trust2")}
            </p>
            <p className="mt-1 leading-relaxed text-white/70">{t("home.trust2Body")}</p>
          </div>
        </div>
      </aside>

      {/* Active question workspace */}
      <div className="px-4 py-6 sm:px-8 lg:px-12 lg:py-10 lg:pb-16">
        <div className="mx-auto max-w-2xl">
          <div className="mb-4 border border-line bg-surface p-4 shadow-soft">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-ink-muted">
              <span>{t("match.progress", { current: step + 1, total: questions.length })}</span>
              <span className="tabular-nums text-teal-dark">
                {Math.round(((step + 1) / questions.length) * 100)}%
              </span>
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-page"
              role="progressbar"
              aria-label={t("match.title")}
              aria-valuetext={t("match.progress", { current: step + 1, total: questions.length })}
              aria-valuemin={1}
              aria-valuemax={questions.length}
              aria-valuenow={step + 1}
            >
              <div
                className="h-full rounded-full bg-teal transition-all"
                style={{ width: `${((step + 1) / questions.length) * 100}%` }}
              />
            </div>
          </div>

          <div className="border border-line border-t-4 border-t-teal bg-surface p-6 shadow-soft sm:p-8">
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="text-xl font-bold text-navy outline-none sm:text-2xl"
            >
              {t(`match.q.${q!.key}`)}
            </h1>
            <div className="mt-5">{q!.render()}</div>
            {/* A failed submit says so, next to the button, with the answers kept (WEB-21) */}
            <div aria-live="assertive">
              {submit.isError && (
                <Alert tone="danger" className="mt-6">
                  {apiErrorMessage(t, submit.error)}
                </Alert>
              )}
            </div>
            <div className="mt-7 flex items-center justify-between gap-3 border-t border-line pt-5">
              <Button
                variant="secondary"
                size="lg"
                className="rounded-full"
                onClick={() => setStep(step - 1)}
              >
                {t("common.back")}
              </Button>
              <Button
                size="lg"
                className="min-w-[140px] flex-1 rounded-full sm:flex-initial sm:px-10"
                disabled={!answered}
                onClick={() => (last ? submit.mutate({ answers: a as MatchingAnswers }) : setStep(step + 1))}
              >
                {last ? t("common.done") : t("common.next")}
              </Button>
            </div>
          </div>
        </div>
      </div>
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
