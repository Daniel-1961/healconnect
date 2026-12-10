// Calm, full-width home page: split hero with compact pill search + trust pillars, 4 steps, specialties, and support/pro CTAs.
import { Button, SearchBar, Skeleton } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import {
  BadgeCheck,
  CalendarCheck,
  ChevronRight,
  CreditCard,
  EyeOff,
  Globe2,
  MessageSquareLock,
  Phone,
  Search,
  Video,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useSeo } from "../lib/seo";

interface Spec {
  id: string;
  slug: string;
  name: string;
  count: number;
}

const FULL_WIDTH = "w-full px-4 sm:px-6 lg:px-10 xl:px-14";

export default function HomePage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [q, setQ] = React.useState("");
  useSeo("", t("home.subtitle"));
  const specs = useQuery({
    queryKey: ["specializations", i18n.language],
    queryFn: () => api.get<Spec[]>("/specializations"),
    staleTime: 300_000,
  });
  const settings = useQuery({
    queryKey: ["public-settings"],
    queryFn: () => api.get<{ callCenterNumber: string | null }>("/public-settings"),
    staleTime: 300_000,
  });

  const steps = [
    { icon: Search, title: t("home.step1"), body: t("home.step1Body") },
    { icon: CalendarCheck, title: t("home.step2"), body: t("home.step2Body") },
    { icon: CreditCard, title: t("home.step3"), body: t("home.step3Body") },
    { icon: Video, title: t("home.step4"), body: t("home.step4Body") },
  ];

  const trust = [
    { icon: BadgeCheck, title: t("home.trust1"), body: t("home.trust1Body") },
    { icon: EyeOff, title: t("home.trust2"), body: t("home.trust2Body") },
    { icon: MessageSquareLock, title: t("home.trust3"), body: t("home.trust3Body") },
  ];

  return (
    <>
      {/* Full-width dark hero with compact pill search and above-the-fold trust pillars */}
      <section className="relative overflow-hidden bg-inverse text-inverse-fg">
        <svg
          viewBox="0 0 1440 320"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <polygon points="0,320 460,95 960,250 1440,60 1440,320" className="fill-teal/15" />
          <polygon points="0,320 320,175 780,295 1240,130 1440,195 1440,320" className="fill-white/5" />
        </svg>

        <div className={`relative py-10 sm:py-14 lg:py-16 ${FULL_WIDTH}`}>
          <div className="grid items-center gap-8 lg:grid-cols-[1.25fr_0.75fr] lg:gap-12">
            <div>
              <h1 className="max-w-3xl text-3xl font-bold leading-tight text-white sm:text-4xl lg:text-5xl">
                {t("home.title")}
              </h1>
              <p className="mt-3 max-w-2xl text-base text-white/80 sm:text-lg">{t("home.subtitle")}</p>

              <div className="mt-6 max-w-md">
                <SearchBar
                  variant="pill"
                  value={q}
                  onChange={setQ}
                  onSubmit={() => navigate(q.trim() ? `/find?q=${encodeURIComponent(q.trim())}` : "/find")}
                  placeholder={t("home.searchPlaceholder")}
                  placeholderShort={t("home.searchPlaceholderShort")}
                  label={t("home.searchLabel")}
                />
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button asChild size="md" className="rounded-full px-6">
                  <Link to="/match">{t("home.getMatched")}</Link>
                </Button>
                <Button
                  asChild
                  size="md"
                  variant="secondary"
                  className="rounded-full border-white/25 bg-white/10 px-5 text-white hover:bg-white/20"
                >
                  <Link to="/find">{t("nav.find")}</Link>
                </Button>
                <span className="text-sm text-white/75">{t("home.getMatchedHint")}</span>
              </div>
            </div>

            <aside
              aria-labelledby="trust"
              className="border border-white/15 bg-white/5 p-5 backdrop-blur-sm sm:p-6"
            >
              <h2 id="trust" className="text-xs font-semibold uppercase tracking-wider text-white/75">
                {t("home.trustTitle")}
              </h2>
              <ul className="mt-4 space-y-4">
                {trust.map((x) => (
                  <li key={x.title} className="flex items-start gap-3.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center bg-teal text-on-teal">
                      <x.icon className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-white">{x.title}</h3>
                      <p className="mt-0.5 text-xs leading-relaxed text-white/75">{x.body}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </aside>
          </div>
        </div>
      </section>

      {/* 4 steps */}
      <section className={`py-10 sm:py-12 ${FULL_WIDTH}`} aria-labelledby="how">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="how" className="text-xl font-bold text-navy sm:text-2xl">
            {t("home.howTitle")}
          </h2>
          <Link
            to="/how-it-works"
            className="inline-flex min-h-touch items-center gap-1 text-sm font-semibold text-teal-dark hover:underline"
          >
            <span>{t("nav.howItWorks")}</span>
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>

        <ol className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s.title}>
              <div className="flex h-full flex-col border border-line bg-surface p-5 shadow-soft">
                <div className="flex items-center justify-between">
                  <span className="inline-flex h-8 w-8 items-center justify-center bg-teal-soft text-xs font-bold text-teal-dark">
                    0{i + 1}
                  </span>
                  <s.icon className="h-5 w-5 text-teal" aria-hidden />
                </div>
                <h3 className="mt-4 font-semibold text-navy">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Specialties */}
      <section className="border-y border-line bg-surface py-10 sm:py-12" aria-labelledby="specs">
        <div className={FULL_WIDTH}>
          <div className="flex items-end justify-between gap-4">
            <h2 id="specs" className="text-xl font-bold text-navy sm:text-2xl">
              {t("home.specTitle")}
            </h2>
            <Link
              to="/specializations"
              className="inline-flex min-h-touch shrink-0 items-center gap-1 text-sm font-semibold text-teal-dark hover:underline"
            >
              <span>{t("common.seeAll")}</span>
              <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
          <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {specs.isLoading &&
              Array.from({ length: 8 }, (_, i) => (
                <li key={i}>
                  <Skeleton className="h-14 rounded-none" />
                </li>
              ))}
            {specs.data?.slice(0, 8).map((s) => (
              <li key={s.id}>
                <Link
                  to={`/find?specialization=${s.slug}`}
                  className="flex min-h-[56px] items-center justify-between gap-2 border border-line bg-page/50 px-4 py-3 text-sm font-medium text-navy transition-colors hover:border-teal hover:bg-teal-soft"
                >
                  <span className="truncate">{s.name}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Support, Diaspora & For Professionals in a balanced 3-column full-width row */}
      <section className={`pt-10 ${FULL_WIDTH}`}>
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="flex flex-col justify-between gap-4 border border-line bg-surface p-6 shadow-soft">
            <div>
              <span className="inline-flex h-10 w-10 items-center justify-center bg-teal-soft text-teal-dark">
                <Phone className="h-5 w-5" aria-hidden />
              </span>
              <h2 className="mt-4 text-lg font-semibold text-navy">{t("home.callTitle")}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{t("home.callBody")}</p>
            </div>
            {settings.data?.callCenterNumber && (
              <Button asChild variant="secondary" size="md" className="self-start rounded-full px-5">
                <a href={`tel:${settings.data.callCenterNumber}`}>{settings.data.callCenterNumber}</a>
              </Button>
            )}
          </div>

          {/* FR-26 diaspora landing section */}
          <div className="flex flex-col justify-between gap-4 border border-line bg-surface p-6 shadow-soft">
            <div>
              <span className="inline-flex h-10 w-10 items-center justify-center bg-teal-soft text-teal-dark">
                <Globe2 className="h-5 w-5" aria-hidden />
              </span>
              <h2 className="mt-4 text-lg font-semibold text-navy">{t("home.diasporaTitle")}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{t("home.diasporaBody")}</p>
            </div>
            <Button asChild variant="secondary" size="md" className="self-start rounded-full px-5">
              <Link to="/find?acceptsAbroad=true&currency=USD">{t("home.diasporaCta")}</Link>
            </Button>
          </div>

          <div className="flex flex-col justify-between gap-4 bg-inverse p-6 text-inverse-fg shadow-soft">
            <div>
              <h2 className="text-lg font-semibold text-white">{t("home.proCta")}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-white/80">{t("home.proCtaBody")}</p>
            </div>
            <Button asChild size="md" className="self-start rounded-full px-6">
              <Link to="/pro/apply">{t("home.proCtaButton")}</Link>
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}
