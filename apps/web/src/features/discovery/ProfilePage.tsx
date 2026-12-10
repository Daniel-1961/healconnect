// Prompt 5: professional profile. Clearly shows who can prescribe. City only (privacy). One big "Book a session" button.
import { type ProfessionalProfileDto, type SlotDayDto, canPrescribe } from "@healconnect/shared";
import {
  Avatar,
  Badge,
  Button,
  Card,
  ErrorState,
  PriceTag,
  Rating,
  Skeleton,
  VerifiedBadge,
  sessionTypeIcons,
} from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  CalendarClock,
  GraduationCap,
  Heart,
  Info,
  MapPin,
  Pill,
  RotateCcw,
  Zap,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { useSeo } from "../../lib/seo";
import { useBottomBar } from "../../lib/useBottomBar";
import { useAuth } from "../auth/auth-context";
import { NotFoundPage } from "../../pages/NotFoundPage";
import { useFavorites, useToggleFavorite } from "./favorites";
import { useCurrency } from "./useProCard";

export default function ProfilePage() {
  const { slug } = useParams();
  const { t, i18n } = useTranslation();
  const currency = useCurrency();
  const f = useFormat();
  const { user } = useAuth();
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
  const bookHref = `/book/${p.slug}`;

  return (
    <div className="hc-container pb-28 pt-6 sm:pt-10 lg:pb-10">
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card className="sm:p-6">
            <div className="flex flex-col gap-5 sm:flex-row">
              <Avatar name={p.fullName} src={p.photoUrl} size={96} />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <h1 className="text-2xl font-bold text-navy">{fullName}</h1>
                  {user?.role === "CLIENT" && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => toggleFav.mutate({ id: p.id, save: !saved })}
                      loading={toggleFav.isPending}
                      disabled={favorites.isPending}
                      aria-pressed={saved}
                      aria-label={saved ? t("profile.saved") : t("profile.save")}
                    >
                      <Heart className={saved ? "h-5 w-5 fill-danger text-danger" : "h-5 w-5"} aria-hidden />
                    </Button>
                  )}
                </div>
                <p className="mt-0.5 text-ink-muted">{t(`types.${p.type}`)}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <VerifiedBadge label={t("common.verified")} />
                  {canPrescribe(p.type) && (
                    <Badge tone="teal" icon={Pill}>
                      {t("common.canPrescribe")}
                    </Badge>
                  )}
                  <Rating
                    value={p.rating}
                    label={t("common.ratingLabel", { value: p.rating.toFixed(1) })}
                    count={p.reviewCount}
                    countLabel={t("common.reviews", { count: p.reviewCount })}
                  />
                </div>
                <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-muted">
                  <li className="inline-flex items-center gap-1">
                    <MapPin className="h-4 w-4" aria-hidden />
                    {p.city}
                  </li>
                  <li>{t("profile.experience", { count: p.yearsExperience })}</li>
                  <li>{p.languages.map((l) => t(`languages.${l}`)).join(", ")}</li>
                </ul>
              </div>
            </div>
            {!canPrescribe(p.type) && (
              <p className="mt-4 flex items-center gap-2 rounded-lg bg-page px-3 py-2 text-sm text-ink-muted">
                <Info className="h-4 w-4 shrink-0" aria-hidden />
                {t("profile.whoCanPrescribe")}
              </p>
            )}
          </Card>

          {p.bio && (
            <Card>
              <h2 className="text-lg font-semibold text-navy">{t("profile.about")}</h2>
              <p className="mt-2 whitespace-pre-line leading-relaxed text-ink">{p.bio}</p>
            </Card>
          )}

          <Card>
            <h2 className="text-lg font-semibold text-navy">{t("profile.specializations")}</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {p.specializations.map((s) => (
                <li key={s.slug}>
                  <Link
                    to={`/find?specialization=${s.slug}`}
                    className="inline-flex min-h-touch items-center"
                  >
                    <Badge tone="teal">{s.name}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
            {p.qualifications.length > 0 && (
              <>
                <h2 className="mt-6 text-lg font-semibold text-navy">{t("profile.education")}</h2>
                <ul className="mt-2 space-y-2">
                  {p.qualifications.map((q2) => (
                    <li key={q2.degree + q2.year} className="flex gap-3">
                      <GraduationCap className="mt-0.5 h-5 w-5 shrink-0 text-teal" aria-hidden />
                      <span>
                        <span className="font-medium text-ink">{q2.degree}</span>
                        <span className="block text-sm text-ink-muted">
                          {q2.institution}, {q2.year}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {p.facilities.length > 0 && (
              <>
                <h2 className="mt-6 text-lg font-semibold text-navy">{t("profile.partnerAt")}</h2>
                <ul className="mt-2 space-y-1">
                  {p.facilities.map((f) => (
                    <li key={f.id} className="flex items-center gap-2 text-ink">
                      <Building2 className="h-4 w-4 text-teal" aria-hidden />
                      <Link
                        to={`/facilities/${f.slug}`}
                        className="text-teal underline-offset-2 hover:underline"
                      >
                        {f.name}, {f.city}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>

          <Card>
            <h2 className="text-lg font-semibold text-navy">{t("profile.reviews")}</h2>
            {p.latestReviews.length === 0 ? (
              <p className="mt-2 text-ink-muted">{t("profile.noReviews")}</p>
            ) : (
              <>
                {Object.keys(p.reviewSummary.tags).length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {Object.entries(p.reviewSummary.tags).map(([tag, n]) => (
                      <li key={tag}>
                        <Badge>
                          {t(`review.tagNames.${tag}`)} · {n}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
                <ul className="mt-4 divide-y divide-line">
                  {p.latestReviews.map((r) => (
                    <li key={r.id} className="py-4">
                      <div className="flex items-center justify-between">
                        <Rating value={r.rating} label={t("common.ratingLabel", { value: r.rating })} />
                        <span className="text-sm text-ink-muted">{f.date(r.createdAt)}</span>
                      </div>
                      {r.text && <p className="mt-2 text-ink">{r.text}</p>}
                      {r.authorName && <p className="mt-1 text-sm text-ink-muted">— {r.authorName}</p>}
                      {r.reply && (
                        <div className="mt-3 rounded-lg bg-page p-3 text-sm">
                          <p className="font-medium text-navy">{t("profile.reply")}</p>
                          <p className="mt-1 text-ink">{r.reply}</p>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </div>

        <aside className="space-y-6">
          <Card className="lg:sticky lg:top-24">
            <h2 className="text-lg font-semibold text-navy">{t("profile.fees")}</h2>
            <ul className="mt-3 divide-y divide-line">
              {p.fees.map((f) => {
                const Icon = sessionTypeIcons[f.sessionType];
                return (
                  <li key={f.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="inline-flex items-center gap-2 text-ink">
                      <Icon className="h-4 w-4 text-ink-muted" aria-hidden />
                      {t(`sessionTypes.${f.sessionType}`)} ·{" "}
                      {t("common.minutes", { count: f.durationMinutes })}
                    </span>
                    <PriceTag amount={currency === "USD" ? f.priceUsd : f.priceEtb} currency={currency} />
                  </li>
                );
              })}
            </ul>
            {p.packages.length > 0 && (
              <div className="mt-3 rounded-lg bg-teal-soft p-3 text-sm">
                <p className="font-semibold text-navy">{t("profile.packages")}</p>
                {p.packages.map((k) => (
                  <p key={k.id} className="mt-1 flex justify-between text-ink">
                    <span>{t("profile.packageSessions", { count: k.sessionCount })}</span>
                    <PriceTag amount={currency === "USD" ? k.priceUsd : k.priceEtb} currency={currency} />
                  </p>
                ))}
              </div>
            )}
            <ul className="mt-4 space-y-1.5 text-sm text-ink-muted">
              {p.freeFollowUpDays > 0 && (
                <li className="flex items-center gap-2">
                  <RotateCcw className="h-4 w-4 text-teal" aria-hidden />
                  {t("profile.freeFollowUp", { count: p.freeFollowUpDays })}
                </li>
              )}
              <li className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-teal" aria-hidden />
                {p.instantBooking ? t("profile.instantBooking") : t("profile.manualAccept")}
              </li>
            </ul>

            <h2 className="mt-6 flex items-center gap-2 text-lg font-semibold text-navy">
              <CalendarClock className="h-5 w-5 text-teal" aria-hidden />
              {t("profile.nextSlots")}
            </h2>
            {slots.isLoading ? (
              <Skeleton className="mt-3 h-20" />
            ) : slots.isError ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-muted" role="alert">
                <span>{t("booking.slotsError")}</span>
                <Button variant="secondary" size="sm" onClick={() => void slots.refetch()}>
                  {t("common.retry")}
                </Button>
              </div>
            ) : nextSlots.length === 0 ? (
              <p className="mt-2 text-sm text-ink-muted">{t("booking.noSlotsAtAll")}</p>
            ) : (
              <ul className="mt-3 grid grid-cols-2 gap-2">
                {nextSlots.map((s) => (
                  <li key={s.startsAt}>
                    <Link
                      to={`${bookHref}?start=${encodeURIComponent(s.startsAt)}`}
                      className="block rounded-control border border-line-strong px-2 py-2 text-center text-sm hover:border-teal"
                    >
                      <span className="block whitespace-nowrap font-semibold text-navy">
                        {f.time(s.startsAt)}
                      </span>
                      {f.ethClock(s.startsAt) && (
                        <span className="block text-xs text-ink-muted">{f.ethClock(s.startsAt)}</span>
                      )}
                      <span className="block text-xs text-ink-muted">{f.day(s.startsAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 flex gap-2 text-sm text-ink-muted">
              <MapPin className="h-4 w-4 shrink-0" aria-hidden />
              {t("profile.locationCityOnly")}
            </p>
            <Button asChild size="lg" block className="mt-5 hidden lg:inline-flex">
              <Link to={bookHref}>{t("profile.book")}</Link>
            </Button>
          </Card>
        </aside>
      </div>

      {/* Sticky book button on phones; the crisis button floats above it (WEB-23) */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 p-3 backdrop-blur lg:hidden">
        <Button asChild size="lg" block>
          <Link to={bookHref}>{t("profile.book")}</Link>
        </Button>
      </div>
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div className="hc-container space-y-4 py-10" aria-hidden>
      <div className="hc-card flex gap-5 p-6">
        <Skeleton className="h-24 w-24 rounded-full" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-7 w-1/2" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
      <Skeleton className="h-40" />
    </div>
  );
}
