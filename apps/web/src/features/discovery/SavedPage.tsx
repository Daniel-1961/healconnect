// Saved professionals (WEB-22). Reuses the clinical credential cards with quick book and unsave actions.
import { Button, EmptyState, ErrorState, ProfessionalCard, ProfessionalCardSkeleton } from "@healconnect/ui";
import { ArrowRight, Heart, HeartOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useSeo } from "../../lib/seo";
import { useBookingModal } from "../booking/booking-modal";
import { useFavorites, useToggleFavorite } from "./favorites";
import { useCurrency, useProCardProps } from "./useProCard";

const FULL_WIDTH = "w-full px-4 sm:px-6 lg:px-10 xl:px-14";

export default function SavedPage() {
  const { t } = useTranslation();
  useSeo(t("saved.title"), t("saved.body"));
  const q = useFavorites();
  const toggle = useToggleFavorite();
  const { openBooking } = useBookingModal();
  const toCard = useProCardProps();
  const currency = useCurrency();

  return (
    <div>
      {/* Full-width dark clinical header */}
      <section className="relative overflow-hidden bg-inverse text-inverse-fg">
        <svg
          viewBox="0 0 1440 200"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <polygon points="0,200 420,70 940,175 1440,45 1440,200" className="fill-teal/15" />
          <polygon points="0,200 280,140 760,200 1220,95 1440,150 1440,200" className="fill-white/5" />
        </svg>
        <div className={`relative py-8 sm:py-10 ${FULL_WIDTH}`}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-2xl">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold uppercase tracking-wider text-white/90">
                <Heart className="h-3.5 w-3.5 fill-[#38B2AC] text-[#38B2AC]" aria-hidden />
                {t("nav.favorites")}
              </span>
              <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
                {t("saved.title")}
              </h1>
              <p className="mt-1.5 text-sm text-white/80 sm:text-base">{t("saved.body")}</p>
            </div>
            {(q.data?.length ?? 0) > 0 && (
              <span className="inline-flex shrink-0 items-center gap-2 self-start rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs font-semibold text-white sm:self-end">
                <span className="tabular-nums text-[#7AD3C8]">{q.data!.length}</span>
                <span>{t("saved.title")}</span>
              </span>
            )}
          </div>
        </div>
      </section>

      <div className={`py-8 ${FULL_WIDTH}`}>
        {q.isError ? (
          <div className="border border-line bg-surface p-6 shadow-soft">
            <ErrorState
              headingLevel={2}
              title={t("common.errorTitle")}
              description={t("common.errorBody")}
              retryLabel={t("common.retry")}
              onRetry={() => void q.refetch()}
            />
          </div>
        ) : q.isPending ? (
          <ul className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <li key={i}>
                <ProfessionalCardSkeleton />
              </li>
            ))}
          </ul>
        ) : q.data.length === 0 ? (
          <div className="border border-line bg-surface py-14 shadow-soft">
            <EmptyState
              headingLevel={2}
              icon={Heart}
              title={t("saved.emptyTitle")}
              description={t("saved.emptyBody")}
              action={
                <Button asChild size="lg" className="rounded-full px-6">
                  <Link to="/find">{t("saved.find")}</Link>
                </Button>
              }
            />
          </div>
        ) : (
          <ul className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {q.data.map((p) => {
              const busy = toggle.isPending && toggle.variables?.id === p.id;
              return (
                <li key={p.id} className="flex flex-col">
                  <div className="flex-1">
                    <ProfessionalCard {...toCard(p, currency)} />
                  </div>
                  <div className="flex items-center justify-between gap-2 border border-t-0 border-line bg-surface px-4 py-3">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => toggle.mutate({ id: p.id, save: false })}
                      className="rounded-full text-ink-muted hover:bg-danger-soft hover:text-danger"
                    >
                      <HeartOff className="h-3.5 w-3.5" aria-hidden />
                      {t("common.remove")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="rounded-full px-4"
                      onClick={() => openBooking({ slug: p.slug })}
                    >
                      {t("profile.book")}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
