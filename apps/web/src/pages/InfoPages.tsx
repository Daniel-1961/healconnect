// Specializations, How it works and Privacy pages (FR-01, FR-07, Prompt 12).
import { Button, Card, Skeleton } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, CreditCard, RotateCcw, Search, Video } from "lucide-react";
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
  return (
    <div className="hc-container max-w-3xl py-10">
      <h1 className="text-3xl font-bold text-navy">{t("how.title")}</h1>
      <ol className="mt-8 space-y-4">
        {steps.map((s, i) => (
          <li key={s.title}>
            <Card className="flex gap-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal font-bold text-on-teal">
                {i + 1}
              </span>
              <div>
                <h2 className="flex items-center gap-2 font-semibold text-navy">
                  <s.icon className="h-5 w-5 text-teal" aria-hidden />
                  {s.title}
                </h2>
                <p className="mt-1 text-ink-muted">{s.body}</p>
              </div>
            </Card>
          </li>
        ))}
      </ol>
      <h2 className="mt-12 text-2xl font-bold text-navy">{t("how.faqTitle")}</h2>
      <div className="mt-4 space-y-3">
        {[1, 2, 3, 4].map((n) => (
          <details key={n} className="hc-card group p-5">
            <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between font-semibold text-navy">
              {t(`how.q${n}`)}
              <span className="text-teal transition-transform group-open:rotate-45" aria-hidden>
                +
              </span>
            </summary>
            <p className="mt-2 text-ink-muted">{t(`how.a${n}`)}</p>
          </details>
        ))}
      </div>
      <div className="mt-10 flex flex-wrap gap-3">
        <Button asChild size="lg">
          <Link to="/find">{t("nav.find")}</Link>
        </Button>
        <Button asChild size="lg" variant="secondary">
          <Link to="/match">{t("nav.getMatched")}</Link>
        </Button>
      </div>
    </div>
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
