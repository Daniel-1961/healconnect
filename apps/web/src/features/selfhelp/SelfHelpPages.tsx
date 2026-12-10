// Self-help area (FR-27): articles and videos, self-checks (PHQ-9, GAD-7) and guided breathing.
import { SELF_CHECKS, scoreSelfCheck, type SelfCheckResult } from "@healconnect/shared";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  FilterChips,
  SearchBar,
  Skeleton,
  Switch,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  Brain,
  ChevronLeft,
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
import { Link, Navigate, useParams } from "react-router-dom";
import { useCrisis } from "../../components/crisis-context";
import { api } from "../../lib/api";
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
    <div className="hc-container py-8">
      <h1 className="text-2xl font-bold text-navy sm:text-3xl">{t("selfHelp.title")}</h1>
      <p className="mt-2 max-w-2xl text-ink-muted">{t("selfHelp.subtitle")}</p>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {tools.map((tool) => (
          <Link
            key={tool.to}
            to={tool.to}
            className="rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"
          >
            <Card className="flex h-full gap-3 transition hover:border-teal">
              <tool.icon className="h-6 w-6 shrink-0 text-teal" aria-hidden />
              <div>
                <p className="font-semibold text-navy">{tool.title}</p>
                <p className="text-sm text-ink-muted">{tool.body}</p>
              </div>
            </Card>
          </Link>
        ))}
      </div>

      <div className="mt-8 space-y-3">
        <SearchBar
          value={q}
          onChange={setQ}
          onSubmit={() => setQuery(q.trim())}
          placeholder={t("selfHelp.searchPlaceholder")}
          buttonLabel={t("common.search")}
          label={t("selfHelp.searchPlaceholder")}
        />
        <FilterChips
          label={t("selfHelp.categories")}
          multiple={false}
          options={CATEGORIES.map((c) => ({ value: c, label: t(`selfHelp.cat.${c}`) }))}
          selected={cat ? [cat] : []}
          onToggle={(v) => setCat(cat === v ? null : v)}
        />
      </div>

      {list.isError ? (
        <ErrorState
          title={t("common.errorTitle")}
          retryLabel={t("common.retry")}
          onRetry={() => void list.refetch()}
        />
      ) : list.isLoading ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : list.data!.length === 0 ? (
        <EmptyState title={t("selfHelp.none")} icon={BookOpen} />
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.data!.map((a) => (
            <Link
              key={a.id}
              to={`/self-help/${a.slug}`}
              className="rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"
            >
              <Card className="flex h-full flex-col overflow-hidden p-0 transition hover:border-teal">
                {a.coverUrl && (
                  <img src={a.coverUrl} alt="" loading="lazy" className="aspect-[16/9] w-full object-cover" />
                )}
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex items-center gap-2">
                    <Badge tone="teal">{t(`selfHelp.cat.${a.category}`)}</Badge>
                    {a.kind === "VIDEO" && (
                      <PlayCircle className="h-4 w-4 text-teal" aria-label={t("selfHelp.video")} />
                    )}
                  </div>
                  <p className="font-semibold text-navy">{a.title}</p>
                  {a.summary && <p className="text-sm text-ink-muted">{a.summary}</p>}
                  <p className="mt-auto text-xs text-ink-muted">
                    {t("selfHelp.minutesRead", { count: a.readingMinutes })}
                  </p>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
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
          <Card className="mt-10 bg-teal-soft">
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
          </Card>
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
  // Answers live in this tab's session storage, so opening a crisis option and coming back keeps them (SAF-04).
  const storeKey = `hc-selfcheck-${tool}`;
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
    onSuccess: () => toast({ title: t("selfHelp.saved"), tone: "success" }),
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
          <Card className="mt-4 space-y-4 border-danger/40 bg-danger-soft">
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
          </Card>
        ) : (
          <Card className="mt-4 space-y-3">
            <p className="text-sm text-ink-muted">
              {t("selfHelp.yourScore", { score: result.score, max: def.maxScore })}
            </p>
            <p className="text-xl font-semibold text-navy">{t(`selfHelp.band.${result.band}`)}</p>
            <p className="text-ink">{t(`selfHelp.bandText.${result.band}`)}</p>
            <p className="text-sm text-ink-muted">{t("selfHelp.notDiagnosis")}</p>
          </Card>
        )}
        {result.crisis ? null : result.suggestHelp ? (
          <Card className="mt-4 bg-teal-soft">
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
          </Card>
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
        {user?.role === "CLIENT" && (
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
          </div>
        )}
        <p className="mt-8 text-xs text-ink-muted">{t("selfHelp.attribution")}</p>
      </div>
    );
  }

  return (
    <div className="hc-container max-w-2xl py-8">
      <Link to="/self-help" className="inline-flex min-h-touch items-center gap-1 text-teal">
        <ChevronLeft className="h-4 w-4" aria-hidden />
        {t("selfHelp.title")}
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
            <fieldset className="rounded-card border border-line bg-surface p-4">
              <legend className="sr-only">{item}</legend>
              <p className="font-medium text-ink" aria-hidden>
                {i + 1}. {item}
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {text.options.map((opt, v) => {
                  const checked = answers[i] === v;
                  return (
                    <label
                      key={v}
                      className={`flex min-h-touch cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 ${checked ? "border-teal bg-teal-soft" : "border-line"}`}
                    >
                      <input
                        type="radio"
                        name={`q${i}`}
                        className="h-5 w-5 accent-teal"
                        checked={checked}
                        onChange={() => answer(i, v)}
                      />
                      <span>{opt}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </li>
        ))}
      </ol>
      <Button
        block
        className="mt-6"
        disabled={!done}
        onClick={() => setResult(scoreSelfCheck(def, answers as number[]))}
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
