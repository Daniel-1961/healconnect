// Self-help area (FR-27): articles and videos, self-checks (PHQ-9, GAD-7) and guided breathing.
import { SELF_CHECKS, scoreSelfCheck, type SelfCheckResult } from "@healconnect/shared";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  FilterChips,
  RadioGroup,
  SearchBar,
  Skeleton,
  Switch,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  Brain,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  HeartHandshake,
  Phone,
  PlayCircle,
  Volume2,
  VolumeX,
  Wind,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { useCrisis } from "../../components/crisis-context";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
import { Markdown } from "../../lib/markdown";
import { useSeo } from "../../lib/seo";
import { useAuth } from "../auth/auth-context";

const CATEGORIES = ["anxiety", "depression", "stress", "sleep", "relationships", "grief"] as const;
type Category = (typeof CATEGORIES)[number];

interface ArticleCard {
  id: string;
  slug: string;
  kind: "ARTICLE" | "VIDEO";
  title: string;
  summary: string | null;
  coverUrl: string | null;
  category: Category;
  readingMinutes: number;
}

const FULL_WIDTH = "w-full px-4 sm:px-6 lg:px-10 xl:px-14";

// ---------------- List ----------------
export function SelfHelpPage() {
  const { t, i18n } = useTranslation();
  useSeo(t("selfHelp.title"), t("selfHelp.subtitle"));
  const [cat, setCat] = React.useState<Category | null>(null);
  const [q, setQ] = React.useState("");
  const [query, setQuery] = React.useState("");
  const list = useQuery({
    queryKey: ["articles", i18n.language, cat, query],
    queryFn: () =>
      api.get<ArticleCard[]>("/self-help/articles", {
        locale: i18n.language,
        category: cat ?? undefined,
        q: query || undefined,
      }),
  });
  const tools = [
    {
      to: "/self-help/check/phq9",
      icon: Brain,
      title: t("selfHelp.phq9Title"),
      body: t("selfHelp.phq9Body"),
    },
    {
      to: "/self-help/check/gad7",
      icon: ClipboardCheck,
      title: t("selfHelp.gad7Title"),
      body: t("selfHelp.gad7Body"),
    },
    {
      to: "/self-help/breathing",
      icon: Wind,
      title: t("selfHelp.breathingTitle"),
      body: t("selfHelp.breathingBody"),
    },
  ];
  return (
    <>
      {/* Full-width dark hero header with compact pill search */}
      <section className="relative overflow-hidden bg-inverse text-inverse-fg">
        <svg
          viewBox="0 0 1440 240"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <polygon points="0,240 420,75 940,195 1440,50 1440,240" className="fill-teal/15" />
          <polygon points="0,240 280,145 760,225 1220,105 1440,160 1440,240" className="fill-white/5" />
        </svg>

        <div className={`relative py-9 sm:py-11 ${FULL_WIDTH}`}>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
                {t("selfHelp.title")}
              </h1>
              <p className="mt-2 text-base text-white/80 sm:text-lg">{t("selfHelp.subtitle")}</p>
            </div>
            <div className="w-full lg:w-80 xl:w-96">
              <SearchBar
                variant="pill"
                value={q}
                onChange={setQ}
                onSubmit={() => setQuery(q.trim())}
                placeholder={t("selfHelp.searchPlaceholder")}
                label={t("selfHelp.searchPlaceholder")}
              />
            </div>
          </div>
        </div>
      </section>

      <div className={`py-8 sm:py-10 ${FULL_WIDTH}`}>
        {/* 3 interactive self-help tools */}
        <div className="grid gap-4 sm:grid-cols-3">
          {tools.map((tool) => (
            <Link
              key={tool.to}
              to={tool.to}
              className="group flex h-full items-start justify-between gap-3 border border-line border-t-2 border-t-teal bg-surface p-5 shadow-soft transition hover:border-teal hover:shadow-lift focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"
            >
              <div className="flex items-start gap-3.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center bg-teal-soft text-teal-dark">
                  <tool.icon className="h-5 w-5" aria-hidden />
                </span>
                <div>
                  <p className="font-semibold text-navy group-hover:text-teal-dark">{tool.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-ink-muted">{tool.body}</p>
                </div>
              </div>
              <ChevronRight
                className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-teal"
                aria-hidden
              />
            </Link>
          ))}
        </div>

        {/* Topic filter chips */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
          <FilterChips
            label={t("selfHelp.categories")}
            multiple={false}
            options={CATEGORIES.map((c) => ({ value: c, label: t(`selfHelp.cat.${c}`) }))}
            selected={cat ? [cat] : []}
            onToggle={(v) => setCat(cat === v ? null : v)}
          />
          {(cat || query) && (
            <button
              type="button"
              onClick={() => {
                setCat(null);
                setQ("");
                setQuery("");
              }}
              className="min-h-touch px-2 text-sm font-medium text-teal-dark hover:underline"
            >
              {t("find.clearFilters")}
            </button>
          )}
        </div>

        {/* Articles & videos grid */}
        {list.isError ? (
          <div className="mt-6">
            <ErrorState
              title={t("common.errorTitle")}
              retryLabel={t("common.retry")}
              onRetry={() => void list.refetch()}
            />
          </div>
        ) : list.isLoading ? (
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-44 rounded-none" />
            ))}
          </div>
        ) : list.data!.length === 0 ? (
          <div className="mt-6 border border-line bg-surface shadow-soft">
            <EmptyState title={t("selfHelp.none")} icon={BookOpen} />
          </div>
        ) : (
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {list.data!.map((a) => (
              <Link
                key={a.id}
                to={`/self-help/${a.slug}`}
                className="group flex h-full flex-col overflow-hidden border border-line bg-surface shadow-soft transition hover:border-teal/60 hover:shadow-lift focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"
              >
                {a.coverUrl ? (
                  <img src={a.coverUrl} alt="" loading="lazy" className="aspect-[16/9] w-full object-cover" />
                ) : (
                  <div className="h-1.5 w-full bg-teal" aria-hidden />
                )}
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="teal" className="text-xs">
                      {t(`selfHelp.cat.${a.category}`)}
                    </Badge>
                    {a.kind === "VIDEO" && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-dark">
                        <PlayCircle className="h-3.5 w-3.5" aria-hidden />
                        {t("selfHelp.video")}
                      </span>
                    )}
                  </div>
                  <h2 className="font-semibold leading-snug text-navy group-hover:text-teal-dark">
                    {a.title}
                  </h2>
                  {a.summary && <p className="text-sm leading-relaxed text-ink-muted">{a.summary}</p>}
                </div>
                <div className="mt-auto flex items-center justify-between border-t border-line bg-page/50 px-4 py-2.5 text-xs text-ink-muted">
                  <span>{t("selfHelp.minutesRead", { count: a.readingMinutes })}</span>
                  <ChevronRight className="h-3.5 w-3.5 text-ink-muted group-hover:text-teal" aria-hidden />
                </div>
              </Link>
            ))}
          </div>
        )}

        {/* Supportive CTA strip */}
        <div className="mt-10 flex flex-col items-start justify-between gap-4 bg-inverse p-6 text-inverse-fg shadow-soft sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-semibold text-white">{t("selfHelp.talkTitle")}</h2>
            <p className="mt-1 text-sm text-white/80">{t("selfHelp.talkBody")}</p>
          </div>
          <div className="flex flex-wrap gap-2.5 sm:shrink-0">
            <Button asChild size="sm" className="rounded-full px-5">
              <Link to="/match">{t("nav.getMatched")}</Link>
            </Button>
            <Button
              asChild
              size="sm"
              variant="secondary"
              className="rounded-full border-white/25 bg-white/10 px-5 text-white hover:bg-white/20"
            >
              <Link to="/find">{t("nav.find")}</Link>
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}

// ---------------- Article ----------------
interface ArticleFull extends ArticleCard {
  body: string;
  videoUrl: string | null;
  reviewedBy: string | null;
  locale: string;
  publishedAt: string | null;
}

export function ArticlePage() {
  const { slug } = useParams();
  const { t, i18n } = useTranslation();
  const q = useQuery({
    queryKey: ["article", slug, i18n.language],
    queryFn: () => api.get<ArticleFull>(`/self-help/articles/${slug}`, { locale: i18n.language }),
  });
  useSeo(q.data?.title ?? t("selfHelp.title"), q.data?.summary ?? undefined);
  if (q.isError)
    return (
      <ErrorState
        title={t("common.errorTitle")}
        retryLabel={t("common.retry")}
        onRetry={() => void q.refetch()}
      />
    );
  const a = q.data;
  return (
    <article className="hc-container max-w-3xl py-8">
      <Link to="/self-help" className="inline-flex min-h-touch items-center gap-1 text-teal">
        <ChevronLeft className="h-4 w-4" aria-hidden />
        {t("selfHelp.title")}
      </Link>
      {!a ? (
        <div className="mt-4 space-y-3">
          <Skeleton className="h-10 w-3/4" />
          <Skeleton className="h-64" />
        </div>
      ) : (
        <>
          <div className="mt-4">
            <Badge tone="teal">{t(`selfHelp.cat.${a.category}`)}</Badge>
          </div>
          <h1 className="mt-2 text-3xl font-bold text-navy">{a.title}</h1>
          <p className="mt-2 text-sm text-ink-muted">
            {t("selfHelp.minutesRead", { count: a.readingMinutes })}
            {a.reviewedBy && <> · {t("selfHelp.reviewedBy", { name: a.reviewedBy })}</>}
          </p>
          {a.locale !== i18n.language && <Alert className="mt-4">{t("selfHelp.notTranslated")}</Alert>}
          {a.coverUrl && <img src={a.coverUrl} alt="" className="mt-6 w-full rounded-card object-cover" />}
          {a.videoUrl &&
            (/\.(mp4|webm)(\?|$)/.test(a.videoUrl) ? (
              <video
                src={a.videoUrl}
                controls
                preload="none"
                className="mt-6 w-full rounded-card bg-inverse"
              />
            ) : (
              <Button asChild variant="secondary" className="mt-6">
                <a href={a.videoUrl} target="_blank" rel="noopener noreferrer">
                  <PlayCircle className="h-4 w-4" aria-hidden />
                  {t("selfHelp.watchVideo")}
                </a>
              </Button>
            ))}
          <div className="mt-6">
            <Markdown source={a.body} />
          </div>
          <div className="mt-10 border border-teal/25 bg-teal-soft p-5">
            <p className="font-semibold text-navy">{t("selfHelp.talkTitle")}</p>
            <p className="mt-1 text-ink-muted">{t("selfHelp.talkBody")}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button asChild>
                <Link to="/match">{t("nav.getMatched")}</Link>
              </Button>
              <Button asChild variant="secondary">
                <Link to="/find">{t("nav.find")}</Link>
              </Button>
            </div>
          </div>
        </>
      )}
    </article>
  );
}

// ---------------- Self-check ----------------
export function SelfCheckPage() {
  const { tool } = useParams();
  const { t, i18n } = useTranslation();
  const openCrisis = useCrisis();
  const { user } = useAuth();
  const toast = useToast();
  const def = SELF_CHECKS[tool as "phq9" | "gad7"];
  const lng = (["en", "am", "om"].includes(i18n.language) ? i18n.language : "en") as "en" | "am" | "om";
  // A step of a care plan (?plan=…&item=…): the answers are sent to the plan, and the professional sees the score
  const [params] = useSearchParams();
  const planId = params.get("plan");
  const itemId = params.get("item");
  const forPlan = user?.role === "CLIENT" && !!planId && !!itemId;
  const qc = useQueryClient();
  // Answers live in this tab's session storage, so opening a crisis option and coming back keeps them (SAF-04).
  const storeKey = forPlan ? `hc-selfcheck-${tool}-${itemId}` : `hc-selfcheck-${tool}`;
  const [answers, setAnswers] = React.useState<(number | null)[]>(() => {
    const empty = def ? def.text.en.items.map(() => null) : [];
    try {
      const saved = JSON.parse(sessionStorage.getItem(storeKey) ?? "null") as (number | null)[] | null;
      return saved && saved.length === empty.length ? saved : empty;
    } catch {
      return empty;
    }
  });
  React.useEffect(() => {
    try {
      sessionStorage.setItem(storeKey, JSON.stringify(answers));
    } catch {
      /* storage blocked: answers stay in memory only */
    }
  }, [storeKey, answers]);
  const [result, setResult] = React.useState<SelfCheckResult | null>(null);
  const crisisShown = React.useRef(false);
  useSeo(def ? t(`selfHelp.${def.slug}Title`) : t("selfHelp.title"));
  const save = useMutation({
    mutationFn: () => api.post("/self-checks", { tool: def!.slug, answers }),
    onSuccess: () => {
      toast({ title: t("selfHelp.saved"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["self-checks"] });
    },
  });
  const sendToPlan = useMutation({
    mutationFn: () => api.post(`/care-plans/${planId}/items/${itemId}/assessment`, { answers }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["care"] });
      try {
        sessionStorage.removeItem(storeKey);
      } catch {
        /* storage blocked */
      }
    },
  });
  if (!def) return <Navigate to="/self-help" replace />;
  const text = def.text[lng];

  const answer = (i: number, v: number) => {
    setAnswers(answers.map((a, j) => (j === i ? v : a)));
    // Any answer about self-harm shows crisis help first (FR-27)
    if (def.crisisItem === i && v > 0 && !crisisShown.current) {
      crisisShown.current = true;
      openCrisis();
    }
  };
  const done = answers.every((a) => a !== null);

  if (result) {
    return (
      <div className="hc-container max-w-2xl py-8" aria-live="polite">
        <h1 className="text-2xl font-bold text-navy">{t(`selfHelp.${def.slug}Title`)}</h1>
        {result.crisis ? (
          // A self-harm answer: supportive, action-first text instead of the score summary (SAF-04)
          <div className="mt-4 space-y-4 border border-danger/40 bg-danger-soft p-5 shadow-soft">
            <h2 className="flex items-start gap-2 text-xl font-semibold text-navy">
              <HeartHandshake className="mt-0.5 h-6 w-6 shrink-0 text-danger" aria-hidden />
              {t("selfHelp.crisisResultTitle")}
            </h2>
            <p className="text-ink">{t("selfHelp.crisisResultBody")}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="danger" size="lg" onClick={openCrisis}>
                <Phone className="h-5 w-5" aria-hidden />
                {t("selfHelp.crisisResultCall")}
              </Button>
              <Button asChild variant="secondary" size="lg">
                <Link to="/support">{t("selfHelp.crisisResultChat")}</Link>
              </Button>
            </div>
            <Button asChild variant="ghost" block>
              <Link to="/match">{t("selfHelp.crisisResultBook")}</Link>
            </Button>
            <p className="text-sm text-ink-muted">
              {t("selfHelp.crisisResultScore", { score: result.score, max: def.maxScore })}
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3 border border-line bg-surface p-5 shadow-soft">
            <p className="text-sm text-ink-muted">
              {t("selfHelp.yourScore", { score: result.score, max: def.maxScore })}
            </p>
            <p className="text-xl font-semibold text-navy">{t(`selfHelp.band.${result.band}`)}</p>
            <p className="text-ink">{t(`selfHelp.bandText.${result.band}`)}</p>
            <p className="text-sm text-ink-muted">{t("selfHelp.notDiagnosis")}</p>
          </div>
        )}
        {result.crisis ? null : result.suggestHelp ? (
          <div className="mt-4 border border-teal/25 bg-teal-soft p-5">
            <p className="font-semibold text-navy">{t("selfHelp.suggestTitle")}</p>
            <p className="mt-1 text-ink-muted">{t("selfHelp.suggestBody")}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button asChild>
                <Link to="/match">{t("nav.getMatched")}</Link>
              </Button>
              <Button asChild variant="secondary">
                <Link to="/find">{t("nav.find")}</Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button asChild variant="secondary">
              <Link to="/self-help/breathing">{t("selfHelp.breathingTitle")}</Link>
            </Button>
            <Button asChild variant="ghost">
              <Link to="/self-help">{t("selfHelp.readMore")}</Link>
            </Button>
          </div>
        )}
        {forPlan ? (
          <div className="mt-4 space-y-3 border border-line bg-surface p-4" aria-live="polite">
            {sendToPlan.isPending && <p className="text-ink-muted">{t("care.client.sending")}</p>}
            {sendToPlan.isSuccess && <p className="font-medium text-success">{t("care.client.sentToPro")}</p>}
            {sendToPlan.isError && (
              <Alert tone="danger" title={apiErrorMessage(t, sendToPlan.error)}>
                <Button size="sm" className="mt-2" onClick={() => sendToPlan.mutate()}>
                  {t("common.retry")}
                </Button>
              </Alert>
            )}
            <Button asChild variant="secondary">
              <Link to={`/care/${planId}`}>{t("care.client.backToPlan")}</Link>
            </Button>
          </div>
        ) : (
          user?.role === "CLIENT" && (
            <div className="mt-4">
              <Button
                variant="ghost"
                loading={save.isPending}
                disabled={save.isSuccess}
                onClick={() => save.mutate()}
              >
                {save.isSuccess ? t("selfHelp.saved") : t("selfHelp.saveResult")}
              </Button>
              <p className="text-xs text-ink-muted">{t("selfHelp.saveHint")}</p>
              {save.isSuccess && (
                <Link
                  to="/self-help/results"
                  className="mt-1 inline-flex min-h-touch items-center text-sm font-semibold text-teal"
                >
                  {t("selfHelp.results.open")}
                </Link>
              )}
            </div>
          )
        )}
        <p className="mt-8 text-xs text-ink-muted">{t("selfHelp.attribution")}</p>
      </div>
    );
  }

  return (
    <div className="hc-container max-w-2xl py-8">
      <Link
        to={forPlan ? `/care/${planId}` : "/self-help"}
        className="inline-flex min-h-touch items-center gap-1 text-teal"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden />
        {forPlan ? t("care.client.backToPlan") : t("selfHelp.title")}
      </Link>
      <h1 className="mt-2 text-2xl font-bold text-navy">{t(`selfHelp.${def.slug}Title`)}</h1>
      <p className="mt-2 text-ink-muted">{t("selfHelp.checkIntro")}</p>
      {!def.translationValidated[lng] && (
        <Alert className="mt-4">{t("selfHelp.translationNotValidated")}</Alert>
      )}
      <p className="mt-6 font-medium text-ink">{text.intro}</p>
      <ol className="mt-4 space-y-4">
        {text.items.map((item, i) => (
          <li key={i}>
            {/* The shared radio component, as everywhere else (SES-16) */}
            <div className="rounded-card border border-line bg-surface p-4">
              <p className="font-medium text-ink" aria-hidden>
                {i + 1}. {item}
              </p>
              <RadioGroup
                layout="cards"
                className="mt-3 gap-2 sm:grid-cols-2"
                aria-label={`${i + 1}. ${item}`}
                value={answers[i] == null ? "" : String(answers[i])}
                onValueChange={(v) => answer(i, Number(v))}
                options={text.options.map((opt, v) => ({ value: String(v), label: opt }))}
              />
            </div>
          </li>
        ))}
      </ol>
      <Button
        block
        className="mt-6"
        disabled={!done}
        onClick={() => {
          setResult(scoreSelfCheck(def, answers as number[]));
          if (forPlan) sendToPlan.mutate();
        }}
      >
        {t("selfHelp.seeResult")}
      </Button>
      <p className="mt-6 text-xs text-ink-muted">{t("selfHelp.attribution")}</p>
    </div>
  );
}

// ---------------- Breathing ----------------
const PHASES = [
  { key: "in", seconds: 4, scale: 1 },
  { key: "hold", seconds: 2, scale: 1 },
  { key: "out", seconds: 6, scale: 0.55 },
] as const;

function useChime(enabled: boolean) {
  const ctx = React.useRef<AudioContext | null>(null);
  return React.useCallback(
    (freq: number) => {
      if (!enabled) return;
      try {
        ctx.current ??= new AudioContext();
        const ac = ctx.current;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, ac.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.12, ac.currentTime + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 1.2);
        osc.connect(gain).connect(ac.destination);
        osc.start();
        osc.stop(ac.currentTime + 1.3);
      } catch {
        /* audio not available: the exercise works without it */
      }
    },
    [enabled],
  );
}

export function BreathingPage() {
  const { t } = useTranslation();
  useSeo(t("selfHelp.breathingTitle"));
  const [running, setRunning] = React.useState(false);
  const [sound, setSound] = React.useState(true);
  const [tick, setTick] = React.useState(0);
  const chime = useChime(sound);
  const cycle = PHASES.reduce((a, p) => a + p.seconds, 0);
  const pos = tick % cycle;
  let phase = 0;
  let acc = 0;
  for (let i = 0; i < PHASES.length; i++) {
    if (pos < acc + PHASES[i]!.seconds) {
      phase = i;
      break;
    }
    acc += PHASES[i]!.seconds;
  }
  const left = acc + PHASES[phase]!.seconds - pos;
  const rounds = Math.floor(tick / cycle);
  React.useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, [running]);
  // Soft tone when the phase changes
  React.useEffect(() => {
    if (running) chime(phase === 0 ? 528 : phase === 2 ? 396 : 440);
  }, [phase, running, chime]);
  const start = () => {
    setTick(0);
    setRunning(true);
  };
  const cur = PHASES[phase]!;
  return (
    <div className="hc-container max-w-xl py-8 text-center">
      <Link to="/self-help" className="inline-flex min-h-touch items-center gap-1 text-teal">
        <ChevronLeft className="h-4 w-4" aria-hidden />
        {t("selfHelp.title")}
      </Link>
      <h1 className="mt-2 text-2xl font-bold text-navy">{t("selfHelp.breathingTitle")}</h1>
      <p className="mt-2 text-ink-muted">{t("selfHelp.breathingIntro")}</p>
      <div className="relative mx-auto mt-10 flex h-72 w-72 items-center justify-center" aria-hidden>
        <div className="absolute inset-0 rounded-full bg-teal-soft" />
        <div
          className="absolute inset-6 rounded-full bg-teal/80 motion-reduce:transition-none"
          style={{
            transform: `scale(${running ? cur.scale : 0.55})`,
            transition: `transform ${running ? cur.seconds : 0.5}s ease-in-out`,
          }}
        />
        <span className="relative text-5xl font-semibold text-on-teal">{running ? left : ""}</span>
      </div>
      <p className="mt-6 text-2xl font-semibold text-navy" aria-live="polite">
        {running ? t(`selfHelp.phase.${cur.key}`) : t("selfHelp.ready")}
      </p>
      {rounds > 0 && <p className="mt-1 text-sm text-ink-muted">{t("selfHelp.rounds", { count: rounds })}</p>}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-4">
        {running ? (
          <Button variant="secondary" onClick={() => setRunning(false)}>
            {t("selfHelp.stop")}
          </Button>
        ) : (
          <Button onClick={start}>{t("selfHelp.start")}</Button>
        )}
        <Switch
          checked={sound}
          onCheckedChange={setSound}
          label={
            <span className="inline-flex items-center gap-1">
              {sound ? (
                <Volume2 className="h-4 w-4" aria-hidden />
              ) : (
                <VolumeX className="h-4 w-4" aria-hidden />
              )}
              {t("selfHelp.sound")}
            </span>
          }
        />
      </div>
      <p className="mt-10 text-sm text-ink-muted">{t("selfHelp.breathingNote")}</p>
    </div>
  );
}
