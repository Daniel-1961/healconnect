// Professional profile page: split hero card, structured credentials, reviews, and sticky booking panel.
import {
  type ProfessionalProfileDto,
  type SessionType,
  type SlotDayDto,
  canPrescribe,
} from "@healconnect/shared";
import { Avatar, Button, ErrorState, PriceTag, Rating, Skeleton, sessionTypeIcons } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import {
  Award,
  BadgeCheck,
  Briefcase,
  Building2,
  CalendarClock,
  ChevronRight,
  Globe,
  GraduationCap,
  Heart,
  Info,
  MapPin,
  MessageSquare,
  Pill,
  RotateCcw,
  Star,
  Zap,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { api, assetUrl } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { useSeo } from "../../lib/seo";
import { useBottomBar } from "../../lib/useBottomBar";
import { NotFoundPage } from "../../pages/NotFoundPage";
import { useAuth } from "../auth/auth-context";
import { useBookingModal } from "../booking/booking-modal";
import { useFavorites, useToggleFavorite } from "./favorites";
import { useCurrency } from "./useProCard";

export default function ProfilePage() {
  const { slug } = useParams();
  const { t, i18n } = useTranslation();
  const currency = useCurrency();
  const f = useFormat();
  const { user } = useAuth();
  const { openBooking } = useBookingModal();
  const q = useQuery({
    queryKey: ["professional", slug, i18n.language],
    queryFn: () => api.get<ProfessionalProfileDto>(`/professionals/${slug}`),
  });
  const p = q.data;
  useBottomBar(!!p);
  useSeo(
    p ? `${[p.title, p.fullName].filter(Boolean).join(" ")} – ${t(`types.${p.type}`)}` : "",
    p?.bio ?? undefined,
  );

  const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const slots = useQuery({
    queryKey: ["slots-preview", p?.id],
    queryFn: () =>
      api.get<{ days: SlotDayDto[] }>(`/professionals/${p!.id}/slots`, {
        from: today,
        days: 7,
        durationMinutes: 50,
      }),
    enabled: !!p,
  });
  // The heart shows the real saved state (WEB-22)
  const favorites = useFavorites();
  const toggleFav = useToggleFavorite();
  const saved = !!p && !!favorites.data?.some((f) => f.id === p.id);

  if (q.isError) {
    return (q.error as { status?: number }).status === 404 ? (
      <NotFoundPage />
    ) : (
      <ErrorState
        headingLevel={1}
        title={t("common.errorTitle")}
        description={t("common.errorBody")}
        retryLabel={t("common.retry")}
        onRetry={() => q.refetch()}
      />
    );
  }
  if (!p) return <ProfileSkeleton />;

  const nextSlots = (slots.data?.days ?? [])
    .flatMap((d) => d.slots.map((s) => ({ ...s, ethiopian: d.ethiopianDate })))
    .slice(0, 6);
  const fullName = [p.title, p.fullName].filter(Boolean).join(" ");
  const languageNames = p.languages.map((l) => t(`languages.${l}`)).join(", ");

  const groupedFees = (() => {
    const map = new Map<SessionType, typeof p.fees>();
    for (const fee of p.fees) {
      const arr = map.get(fee.sessionType) ?? [];
      arr.push(fee);
      map.set(fee.sessionType, arr);
    }
    for (const arr of map.values()) arr.sort((a, b) => a.durationMinutes - b.durationMinutes);
    return [...map.entries()];
  })();

  return (
    <div className="hc-container pb-28 pt-6 sm:pt-8 lg:pb-10">
      {/* Top split-panel hero card */}
      <section className="mb-6 overflow-hidden rounded-none border border-line bg-surface shadow-soft">
        <div className="relative overflow-hidden bg-inverse text-inverse-fg">
          <svg
            viewBox="0 0 1200 220"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <polygon points="0,220 380,65 780,190 1200,45 1200,220" className="fill-teal/20" />
            <polygon points="0,220 260,120 620,210 1050,95 1200,145 1200,220" className="fill-white/5" />
          </svg>

          <div className="relative px-5 pb-16 pt-6 text-center sm:flex sm:items-center sm:justify-between sm:gap-6 sm:px-7 sm:pb-7 sm:pl-[276px] sm:pt-7 sm:text-left md:pl-[300px]">
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-xs font-medium text-white">
                  <BadgeCheck className="h-3.5 w-3.5 text-teal" aria-hidden />
                  {t("common.verified")}
                </span>
                {canPrescribe(p.type) && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-teal px-2.5 py-0.5 text-xs font-semibold text-on-teal">
                    <Pill className="h-3.5 w-3.5" aria-hidden />
                    {t("common.canPrescribe")}
                  </span>
                )}
              </div>

              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">{fullName}</h1>

              <ul className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-white/85 sm:justify-start">
                <li className="inline-flex items-center gap-1.5">
                  <Briefcase className="h-4 w-4 shrink-0 text-teal" aria-hidden />
                  <span>{t(`types.${p.type}`)}</span>
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 shrink-0 text-teal" aria-hidden />
                  <span>{p.city}</span>
                </li>
                {languageNames && (
                  <li className="inline-flex items-center gap-1.5">
                    <Globe className="h-4 w-4 shrink-0 text-teal" aria-hidden />
                    <span>{languageNames}</span>
                  </li>
                )}
              </ul>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5 sm:mt-0 sm:shrink-0 sm:flex-col sm:items-stretch">
              <Button
                type="button"
                size="sm"
                onClick={() => openBooking({ slug: p.slug })}
                className="rounded-full px-5 sm:min-w-[164px]"
              >
                {t("profile.book")}
              </Button>
              {user?.role === "CLIENT" && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => toggleFav.mutate({ id: p.id, save: !saved })}
                  loading={toggleFav.isPending}
                  disabled={favorites.isPending}
                  aria-pressed={saved}
                  className="rounded-full border-white/25 bg-white/10 px-5 text-white hover:bg-white/20 sm:min-w-[164px]"
                >
                  <Heart className={saved ? "h-4 w-4 fill-danger text-danger" : "h-4 w-4"} aria-hidden />
                  <span>{saved ? t("profile.saved") : t("profile.save")}</span>
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="grid sm:grid-cols-[248px_1fr] md:grid-cols-[272px_1fr]">
          {/* Left white stats column with overlapping circular portrait */}
          <div className="relative bg-surface px-4 pb-5 pt-2 text-center sm:px-5 sm:pb-6">
            <div className="relative z-10 mx-auto -mt-14 w-fit rounded-full border-4 border-surface bg-surface ring-2 ring-teal shadow-lift sm:-mt-20">
              <Avatar name={p.fullName} src={assetUrl(p.photoUrl)} size={100} />
            </div>

            <dl className="mt-4 grid grid-cols-3 divide-x divide-line text-center">
              <div className="px-1">
                <dt className="flex items-center justify-center gap-1 text-[11px] font-medium text-ink-muted">
                  <Star className="h-3 w-3 shrink-0 fill-rating text-rating" aria-hidden />
                  <span className="truncate">{t("find.sortRating")}</span>
                </dt>
                <dd className="mt-1 text-base font-bold text-navy">
                  {p.reviewCount > 0 ? p.rating.toFixed(1) : "–"}
                </dd>
              </div>
              <div className="px-1">
                <dt className="flex items-center justify-center gap-1 text-[11px] font-medium text-ink-muted">
                  <MessageSquare className="h-3 w-3 shrink-0 text-teal" aria-hidden />
                  <span className="truncate">{t("profile.reviews")}</span>
                </dt>
                <dd className="mt-1 text-base font-bold text-navy">{p.reviewCount}</dd>
              </div>
              <div className="px-1">
                <dt className="flex items-center justify-center gap-1 text-[11px] font-medium text-ink-muted">
                  <Award className="h-3 w-3 shrink-0 text-teal" aria-hidden />
                  <span className="truncate">{t("profile.experienceLabel")}</span>
                </dt>
                <dd className="mt-1 text-base font-bold text-navy">
                  {t("profile.yearsShort", { count: p.yearsExperience })}
                </dd>
              </div>
            </dl>
          </div>

          {/* Right dark bio panel */}
          <div className="flex flex-col justify-between bg-[#1B2C3B] px-6 py-5 text-white/90 dark:bg-[#101B26] sm:px-7 sm:py-6">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-white/60">
                {t("profile.about")}
              </h2>
              {p.bio ? (
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-white/90 sm:text-base">
                  {p.bio}
                </p>
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-white/75">
                  {t(`types.${p.type}`)} · {p.city} · {t("profile.experience", { count: p.yearsExperience })}
                </p>
              )}
            </div>
            {!canPrescribe(p.type) && (
              <p className="mt-4 flex items-center gap-2 border-t border-white/10 pt-3 text-xs text-white/75">
                <Info className="h-4 w-4 shrink-0 text-teal" aria-hidden />
                <span>{t("profile.whoCanPrescribe")}</span>
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Main content + booking sidebar */}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <section className="overflow-hidden rounded-none border border-line bg-surface shadow-soft">
            <div className="border-b border-line bg-page/60 px-5 py-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-navy">
                {t("profile.specializations")}
              </h2>
            </div>
            <div className="divide-y divide-line">
              <div className="p-5">
                <ul className="flex flex-wrap gap-2">
                  {p.specializations.map((s) => (
                    <li key={s.slug}>
                      <Link
                        to={`/find?specialization=${s.slug}`}
                        className="inline-flex min-h-touch items-center rounded-full border border-line bg-page/70 px-3.5 py-1.5 text-sm font-medium text-ink transition-colors hover:border-teal hover:bg-teal-soft hover:text-teal-dark"
                      >
                        {s.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>

              {p.qualifications.length > 0 && (
                <div className="p-5">
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-navy">
                    {t("profile.education")}
                  </h2>
                  <ul className="mt-3 space-y-3">
                    {p.qualifications.map((q2) => (
                      <li key={q2.degree + q2.year} className="flex items-start gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center bg-teal-soft text-teal-dark">
                          <GraduationCap className="h-4 w-4" aria-hidden />
                        </span>
                        <div className="min-w-0">
                          <p className="font-medium text-navy">{q2.degree}</p>
                          <p className="text-sm text-ink-muted">
                            {q2.institution}, {q2.year}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {p.facilities.length > 0 && (
                <div className="p-5">
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-navy">
                    {t("profile.partnerAt")}
                  </h2>
                  <ul className="mt-3 space-y-2">
                    {p.facilities.map((fac) => (
                      <li key={fac.id}>
                        <Link
                          to={`/facilities/${fac.slug}`}
                          className="flex min-h-touch items-center justify-between gap-3 border border-line bg-page/50 px-3.5 py-2.5 text-sm font-medium text-navy transition-colors hover:border-teal hover:bg-teal-soft/50"
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Building2 className="h-4 w-4 shrink-0 text-teal" aria-hidden />
                            <span className="truncate">
                              {fac.name}, {fac.city}
                            </span>
                          </span>
                          <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>

          <section className="overflow-hidden rounded-none border border-line bg-surface shadow-soft">
            <div className="flex items-center justify-between gap-2 border-b border-line bg-page/60 px-5 py-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-navy">{t("profile.fees")}</h2>
              <span className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-semibold text-navy">
                {currency}
              </span>
            </div>
            <div className="p-5">
              <div className="grid gap-3.5 sm:grid-cols-2">
                {groupedFees.map(([type, fees]) => {
                  const Icon = sessionTypeIcons[type];
                  return (
                    <div key={type} className="border border-line bg-page/30 p-3.5">
                      <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-navy">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center bg-teal-soft text-teal-dark">
                          <Icon className="h-3.5 w-3.5" aria-hidden />
                        </span>
                        <span>{t(`sessionTypes.${type}`)}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {fees.map((fee) => (
                          <button
                            key={fee.id}
                            type="button"
                            onClick={() =>
                              openBooking({
                                slug: p.slug,
                                initialType: fee.sessionType,
                                initialDuration: fee.durationMinutes,
                                initialCurrency: currency,
                              })
                            }
                            className="flex min-h-touch flex-col justify-center border border-line bg-surface px-3 py-2 text-left transition-colors hover:border-teal hover:bg-teal-soft/50"
                          >
                            <span className="text-xs font-medium text-ink-muted">
                              {t("common.minutes", { count: fee.durationMinutes })}
                            </span>
                            <PriceTag
                              amount={currency === "USD" ? fee.priceUsd : fee.priceEtb}
                              currency={currency}
                              className="text-sm font-bold text-navy"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {p.packages.length > 0 && (
                <div className="mt-4 border border-teal/20 bg-teal-soft/75 p-3.5 text-sm">
                  <p className="font-semibold text-navy">{t("profile.packages")}</p>
                  <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
                    {p.packages.map((k) => (
                      <p key={k.id} className="flex justify-between gap-2 text-ink">
                        <span>{t("profile.packageSessions", { count: k.sessionCount })}</span>
                        <PriceTag amount={currency === "USD" ? k.priceUsd : k.priceEtb} currency={currency} />
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="overflow-hidden rounded-none border border-line bg-surface shadow-soft">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-page/60 px-5 py-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-navy">
                {t("profile.reviews")}
              </h2>
              {p.reviewCount > 0 && (
                <Rating
                  value={p.rating}
                  label={t("common.ratingLabel", { value: p.rating.toFixed(1) })}
                  count={p.reviewCount}
                  countLabel={t("common.reviews", { count: p.reviewCount })}
                />
              )}
            </div>
            <div className="p-5">
              {p.latestReviews.length === 0 ? (
                <p className="text-sm text-ink-muted">{t("profile.noReviews")}</p>
              ) : (
                <>
                  {Object.keys(p.reviewSummary.tags).length > 0 && (
                    <ul className="flex flex-wrap gap-2">
                      {Object.entries(p.reviewSummary.tags).map(([tag, n]) => (
                        <li
                          key={tag}
                          className="rounded-full border border-line bg-page/70 px-3 py-1 text-xs font-medium text-ink-muted"
                        >
                          {t(`review.tagNames.${tag}`)} · {n}
                        </li>
                      ))}
                    </ul>
                  )}
                  <ul className="mt-4 divide-y divide-line">
                    {p.latestReviews.map((r) => (
                      <li key={r.id} className="py-4 first:pt-1 last:pb-0">
                        <div className="flex items-center justify-between gap-2">
                          <Rating value={r.rating} label={t("common.ratingLabel", { value: r.rating })} />
                          <span className="text-xs text-ink-muted">{f.date(r.createdAt)}</span>
                        </div>
                        {r.text && <p className="mt-2 text-sm leading-relaxed text-ink">{r.text}</p>}
                        {r.authorName && (
                          <p className="mt-1.5 text-xs font-medium text-ink-muted">— {r.authorName}</p>
                        )}
                        {r.reply && (
                          <div className="mt-3 border-l-2 border-teal bg-page/70 px-3.5 py-2.5 text-sm">
                            <p className="text-xs font-semibold text-navy">{t("profile.reply")}</p>
                            <p className="mt-1 text-ink">{r.reply}</p>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </section>
        </div>

        <aside className="space-y-6">
          <div className="overflow-hidden rounded-none border border-line bg-surface shadow-soft lg:sticky lg:top-24">
            <div className="flex items-center gap-2 bg-inverse px-5 py-3 text-inverse-fg">
              <CalendarClock className="h-4 w-4 text-teal" aria-hidden />
              <h2 className="text-base font-semibold text-white">{t("profile.nextSlots")}</h2>
            </div>

            <div className="p-5">
              {slots.isLoading ? (
                <Skeleton className="h-24" />
              ) : slots.isError ? (
                <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted" role="alert">
                  <span>{t("booking.slotsError")}</span>
                  <Button variant="secondary" size="sm" onClick={() => void slots.refetch()}>
                    {t("common.retry")}
                  </Button>
                </div>
              ) : nextSlots.length === 0 ? (
                <p className="text-sm text-ink-muted">{t("booking.noSlotsAtAll")}</p>
              ) : (
                <ul className="grid grid-cols-2 gap-2">
                  {nextSlots.map((s) => (
                    <li key={s.startsAt}>
                      <button
                        type="button"
                        onClick={() => openBooking({ slug: p.slug, start: s.startsAt })}
                        className="block w-full border border-line bg-page/50 px-2 py-2 text-center text-sm transition-colors hover:border-teal hover:bg-teal-soft/50"
                      >
                        <span className="block whitespace-nowrap font-semibold text-navy">
                          {f.time(s.startsAt)}
                        </span>
                        {f.ethClock(s.startsAt) && (
                          <span className="block text-xs text-ink-muted">{f.ethClock(s.startsAt)}</span>
                        )}
                        <span className="block text-xs text-ink-muted">{f.day(s.startsAt)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <ul className="mt-4 space-y-2 border-t border-line pt-3.5 text-sm text-ink-muted">
                {p.freeFollowUpDays > 0 && (
                  <li className="flex items-center gap-2">
                    <RotateCcw className="h-4 w-4 shrink-0 text-teal" aria-hidden />
                    <span>{t("profile.freeFollowUp", { count: p.freeFollowUpDays })}</span>
                  </li>
                )}
                <li className="flex items-center gap-2">
                  <Zap className="h-4 w-4 shrink-0 text-teal" aria-hidden />
                  <span>{p.instantBooking ? t("profile.instantBooking") : t("profile.manualAccept")}</span>
                </li>
              </ul>

              <p className="mt-4 flex gap-2 border-t border-line pt-3.5 text-xs text-ink-muted">
                <MapPin className="h-4 w-4 shrink-0" aria-hidden />
                <span>{t("profile.locationCityOnly")}</span>
              </p>

              <Button
                type="button"
                size="lg"
                block
                className="mt-4 hidden rounded-full lg:inline-flex"
                onClick={() => openBooking({ slug: p.slug })}
              >
                {t("profile.book")}
              </Button>
            </div>
            <div className="h-1.5 w-full bg-inverse" aria-hidden />
          </div>
        </aside>
      </div>

      {/* Sticky book button on phones; the crisis button floats above it (WEB-23) */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 p-3 backdrop-blur lg:hidden">
        <Button
          type="button"
          size="lg"
          block
          className="rounded-full"
          onClick={() => openBooking({ slug: p.slug })}
        >
          {t("profile.book")}
        </Button>
      </div>
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div className="hc-container space-y-6 py-8" aria-hidden>
      <div className="overflow-hidden border border-line bg-surface shadow-soft">
        <div className="h-36 bg-line/40" />
        <div className="grid sm:grid-cols-[248px_1fr] md:grid-cols-[272px_1fr]">
          <div className="px-5 pb-6 pt-2">
            <Skeleton className="mx-auto -mt-16 h-24 w-24 rounded-full border-4 border-surface" />
            <div className="mt-4 grid grid-cols-3 gap-2">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
          </div>
          <div className="space-y-2.5 bg-line/20 p-6">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
          </div>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Skeleton className="h-56 rounded-none" />
        <Skeleton className="h-72 rounded-none" />
      </div>
    </div>
  );
}
