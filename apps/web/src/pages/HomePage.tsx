// Prompt 5: calm home page. One sentence hero, search, "Get matched", 4 steps, specialties, trust, call center.
import { Button, Card, SearchBar, Skeleton } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import {
  BadgeCheck,
  CalendarCheck,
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

  return (
    <>
      <section className="bg-teal-soft">
        <div className="hc-container py-12 sm:py-20">
          <div className="max-w-2xl">
            <h1 className="text-3xl font-bold leading-tight text-navy sm:text-5xl">{t("home.title")}</h1>
            <p className="mt-4 text-lg text-ink-muted">{t("home.subtitle")}</p>
            <SearchBar
              className="mt-8"
              value={q}
              onChange={setQ}
              onSubmit={() => navigate(q.trim() ? `/find?q=${encodeURIComponent(q.trim())}` : "/find")}
              placeholder={t("home.searchPlaceholder")}
              placeholderShort={t("home.searchPlaceholderShort")}
              label={t("home.searchLabel")}
              buttonLabel={t("common.search")}
            />
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button asChild variant="secondary" size="lg">
                <Link to="/match">{t("home.getMatched")}</Link>
              </Button>
              <span className="text-sm text-ink-muted">{t("home.getMatchedHint")}</span>
            </div>
          </div>
        </div>
      </section>

      <section className="hc-container py-14" aria-labelledby="how">
        <h2 id="how" className="text-2xl font-bold text-navy">
          {t("home.howTitle")}
        </h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s.title}>
              <Card className="h-full">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-teal-soft font-bold text-teal-dark">
                    {i + 1}
                  </span>
                  <s.icon className="h-5 w-5 text-teal" aria-hidden />
                </div>
                <h3 className="mt-3 font-semibold text-navy">{s.title}</h3>
                <p className="mt-1 text-sm text-ink-muted">{s.body}</p>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <section className="hc-container pb-14" aria-labelledby="specs">
        <div className="flex items-end justify-between gap-4">
          <h2 id="specs" className="text-2xl font-bold text-navy">
            {t("home.specTitle")}
          </h2>
          <Link to="/specializations" className="shrink-0 text-sm font-semibold text-teal hover:underline">
            {t("common.seeAll")}
          </Link>
        </div>
        <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {specs.isLoading &&
            Array.from({ length: 8 }, (_, i) => (
              <li key={i}>
                <Skeleton className="h-16" />
              </li>
            ))}
          {specs.data?.slice(0, 8).map((s) => (
            <li key={s.id}>
              <Link
                to={`/find?specialization=${s.slug}`}
                className="flex min-h-[64px] items-center rounded-card border border-line bg-surface px-4 font-medium text-navy shadow-soft hover:border-teal hover:bg-teal-soft"
              >
                {s.name}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-surface py-14" aria-labelledby="trust">
        <div className="hc-container">
          <h2 id="trust" className="text-2xl font-bold text-navy">
            {t("home.trustTitle")}
          </h2>
          <div className="mt-6 grid gap-6 sm:grid-cols-3">
            {[
              { icon: BadgeCheck, title: t("home.trust1"), body: t("home.trust1Body") },
              { icon: EyeOff, title: t("home.trust2"), body: t("home.trust2Body") },
              { icon: MessageSquareLock, title: t("home.trust3"), body: t("home.trust3Body") },
            ].map((x) => (
              <div key={x.title} className="flex gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-teal-soft">
                  <x.icon className="h-5 w-5 text-teal" aria-hidden />
                </span>
                <div>
                  <h3 className="font-semibold text-navy">{x.title}</h3>
                  <p className="mt-1 text-sm text-ink-muted">{x.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="hc-container grid gap-4 py-14 md:grid-cols-2">
        <Card className="flex flex-col justify-between gap-4">
          <div>
            <Phone className="h-6 w-6 text-teal" aria-hidden />
            <h2 className="mt-3 text-xl font-semibold text-navy">{t("home.callTitle")}</h2>
            <p className="mt-1 text-ink-muted">{t("home.callBody")}</p>
          </div>
          {settings.data?.callCenterNumber && (
            <Button asChild variant="secondary" size="lg" className="self-start">
              <a href={`tel:${settings.data.callCenterNumber}`}>{settings.data.callCenterNumber}</a>
            </Button>
          )}
        </Card>
        {/* FR-26 diaspora landing section */}
        <Card className="flex flex-col justify-between gap-4">
          <div>
            <Globe2 className="h-6 w-6 text-teal" aria-hidden />
            <h2 className="mt-3 text-xl font-semibold text-navy">{t("home.diasporaTitle")}</h2>
            <p className="mt-1 text-ink-muted">{t("home.diasporaBody")}</p>
          </div>
          <Button asChild variant="secondary" size="lg" className="self-start">
            <Link to="/find?acceptsAbroad=true&currency=USD">{t("home.diasporaCta")}</Link>
          </Button>
        </Card>
      </section>

      <section className="hc-container">
        <div className="flex flex-col items-start justify-between gap-4 rounded-card bg-inverse p-6 text-inverse-fg sm:flex-row sm:items-center sm:p-8">
          <div>
            <h2 className="text-xl font-semibold">{t("home.proCta")}</h2>
            <p className="mt-1 text-inverse-fg/80">{t("home.proCtaBody")}</p>
          </div>
          <Button asChild variant="secondary" size="lg" className="shrink-0">
            <Link to="/pro/apply">{t("home.proCtaButton")}</Link>
          </Button>
        </div>
      </section>
    </>
  );
}
