// Specializations, How it works and Privacy pages (FR-01, FR-07, Prompt 12).
import { Button, Skeleton } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import {
  BadgeCheck,
  CalendarCheck,
  ChevronDown,
  CreditCard,
  EyeOff,
  MessageSquareLock,
  Phone,
  RotateCcw,
  Search,
  Video,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { LoadError } from "../components/Query";
import { useSeo } from "../lib/seo";

export function SpecializationsPage() {
  const { t, i18n } = useTranslation();
  useSeo(t("specsPage.title"), t("specsPage.subtitle"));
  const q = useQuery({
    queryKey: ["specializations", i18n.language],
    queryFn: () => api.get<{ id: string; slug: string; name: string; count: number }[]>("/specializations"),
  });
  return (
    <div className="hc-container py-10">
      <h1 className="text-3xl font-bold text-navy">{t("specsPage.title")}</h1>
      <p className="mt-2 text-ink-muted">{t("specsPage.subtitle")}</p>
      {q.isError && !q.data && <LoadError onRetry={q.refetch} />}
      <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {q.isLoading &&
          Array.from({ length: 9 }, (_, i) => (
            <li key={i}>
              <Skeleton className="h-20" />
            </li>
          ))}
        {q.data?.map((s) => (
          <li key={s.id}>
            <Link
              to={`/find?specialization=${s.slug}`}
              className="hc-card flex min-h-[80px] items-center justify-between gap-3 p-5 hover:border-teal hover:shadow-lift"
            >
              <span className="text-lg font-semibold text-navy">{s.name}</span>
              <span className="rounded-full bg-teal-soft px-3 py-1 text-sm font-medium text-teal-dark">
                {s.count}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const FULL_WIDTH = "w-full px-4 sm:px-6 lg:px-10 xl:px-14";

export function HowItWorksPage() {
  const { t } = useTranslation();
  useSeo(t("how.title"));
  const steps = [
    { icon: Search, title: t("home.step1"), body: t("home.step1Body") },
    { icon: CalendarCheck, title: t("home.step2"), body: t("home.step2Body") },
    { icon: CreditCard, title: t("home.step3"), body: t("home.step3Body") },
    { icon: Video, title: t("home.step4"), body: t("home.step4Body") },
    { icon: RotateCcw, title: t("how.step5"), body: t("how.step5Body") },
  ];
  const trust = [
    { icon: BadgeCheck, title: t("home.trust1"), body: t("home.trust1Body") },
    { icon: EyeOff, title: t("home.trust2"), body: t("home.trust2Body") },
    { icon: MessageSquareLock, title: t("home.trust3"), body: t("home.trust3Body") },
  ];

  return (
    <>
      {/* Full-width dark hero header */}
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

        <div className={`relative py-10 sm:py-12 ${FULL_WIDTH}`}>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">{t("how.title")}</h1>
              <p className="mt-2.5 text-base text-white/80 sm:text-lg">{t("home.subtitle")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3 lg:shrink-0">
              <Button asChild size="md" className="rounded-full px-6">
                <Link to="/find">{t("nav.find")}</Link>
              </Button>
              <Button
                asChild
                size="md"
                variant="secondary"
                className="rounded-full border-white/25 bg-white/10 px-6 text-white hover:bg-white/20"
              >
                <Link to="/match">{t("nav.getMatched")}</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* 5-step process grid */}
      <section className={`py-10 ${FULL_WIDTH}`} aria-label={t("how.title")}>
        <ol className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
          {steps.map((s, i) => (
            <li key={s.title}>
              <div className="flex h-full flex-col border border-line border-t-2 border-t-teal bg-surface p-5 shadow-soft">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center bg-teal-soft text-xs font-bold text-teal-dark">
                    0{i + 1}
                  </span>
                  <s.icon className="h-5 w-5 text-teal" aria-hidden />
                </div>
                <h2 className="mt-4 text-base font-semibold text-navy">{s.title}</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* FAQ + Privacy & Start card */}
      <section className={`pb-6 ${FULL_WIDTH}`}>
        <div className="grid gap-6 lg:grid-cols-[1.35fr_0.65fr]">
          <div className="overflow-hidden border border-line bg-surface shadow-soft">
            <div className="border-b border-line bg-page/60 px-5 py-3.5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-navy">{t("how.faqTitle")}</h2>
            </div>
            <div className="divide-y divide-line">
              {[1, 2, 3, 4].map((n) => (
                <details key={n} className="group">
                  <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-4 px-5 py-3.5 text-sm font-semibold text-navy transition-colors hover:bg-page/40 sm:text-base">
                    <span>{t(`how.q${n}`)}</span>
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180"
                      aria-hidden
                    />
                  </summary>
                  <p className="px-5 pb-4 text-sm leading-relaxed text-ink-muted">{t(`how.a${n}`)}</p>
                </details>
              ))}
            </div>
          </div>

          <aside className="flex flex-col justify-between gap-6 bg-inverse p-6 text-inverse-fg shadow-soft">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-white/75">
                {t("home.trustTitle")}
              </h2>
              <ul className="mt-4 space-y-4">
                {trust.map((x) => (
                  <li key={x.title} className="flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center bg-teal text-on-teal">
                      <x.icon className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-white">{x.title}</h3>
                      <p className="mt-0.5 text-xs leading-relaxed text-white/75">{x.body}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="border-t border-white/15 pt-4">
              <p className="text-sm font-medium text-white">{t("home.callTitle")}</p>
              <p className="mt-0.5 text-xs text-white/75">{t("home.callBody")}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button asChild size="sm" className="rounded-full px-5">
                  <Link to="/find">{t("nav.find")}</Link>
                </Button>
                <Button
                  asChild
                  size="sm"
                  variant="secondary"
                  className="rounded-full border-white/25 bg-white/10 px-4 text-white hover:bg-white/20"
                >
                  <Link to="/support">
                    <Phone className="h-3.5 w-3.5" aria-hidden />
                    <span>{t("nav.support")}</span>
                  </Link>
                </Button>
              </div>
            </div>
          </aside>
        </div>
      </section>
    </>
  );
}

export function PrivacyPage() {
  const { t } = useTranslation();
  useSeo(t("privacy.title"));
  const sections = ["collect", "use", "share", "security", "rights", "children", "contact"] as const;
  return (
    <div className="hc-container max-w-3xl py-10">
      <h1 className="text-3xl font-bold text-navy">{t("privacy.title")}</h1>
      <p className="mt-2 text-ink-muted">{t("privacy.intro")}</p>
      <div className="mt-8 space-y-6">
        {sections.map((s) => (
          <section key={s}>
            <h2 className="text-xl font-semibold text-navy">{t(`privacy.${s}Title`)}</h2>
            <p className="mt-2 whitespace-pre-line leading-relaxed text-ink">{t(`privacy.${s}Body`)}</p>
          </section>
        ))}
      </div>
      <p className="mt-10 text-sm text-ink-muted">{t("privacy.lawNote")}</p>
    </div>
  );
}
