// Organizations in Find (stage O4): the list and each organization's public page. Members stay private; clients
// see the organization, its prices and its free times, and book it (stage O5).
import {
  LANGUAGE_CODES,
  type OrgFeeDto,
  type Paginated,
  type PublicOrgCardDto,
  type PublicOrgDto,
  type SlotDayDto,
} from "@healconnect/shared";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Rating,
  SearchBar,
  Select,
  Skeleton,
} from "@healconnect/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { BadgeCheck, Building2, CalendarClock, Clock, Languages, SearchX, Users } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, useParams, useSearchParams } from "react-router-dom";
import { NotFoundPage } from "../../pages/NotFoundPage";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { useSeo } from "../../lib/seo";

/** Professionals | Organizations, at the top of Find and of the organizations list. */
export function FindTabs() {
  const { t } = useTranslation();
  const tab = ({ isActive }: { isActive: boolean }) =>
    `inline-flex min-h-touch items-center rounded-full px-4 text-sm font-semibold transition-colors ${
      isActive ? "bg-navy text-white" : "text-ink-muted hover:bg-teal-soft/60 hover:text-ink"
    }`;
  return (
    <nav aria-label={t("orgPublic.tabsLabel")} className="flex gap-1">
      <NavLink to="/find" className={tab}>
        {t("orgPublic.tabPros")}
      </NavLink>
      <NavLink to="/organizations" end className={tab}>
        {t("orgPublic.tabOrgs")}
      </NavLink>
    </nav>
  );
}

const PAGE_SIZE = 12;

function OrgCard({ o }: { o: PublicOrgCardDto }) {
  const { t } = useTranslation();
  const f = useFormat();
  return (
    <Link
      to={`/organizations/${o.slug}`}
      className="block h-full rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"
    >
      <Card className="flex h-full flex-col gap-3 transition hover:border-teal">
        <div className="flex items-start gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-teal-soft text-teal">
            <Building2 className="h-6 w-6" aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-navy">{o.name}</p>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-muted">
              <BadgeCheck className="h-3.5 w-3.5 text-teal" aria-hidden />
              {t("orgPublic.checked")}
            </p>
          </div>
        </div>
        {o.ratingCount > 0 && (
          <Rating
            value={o.ratingAvg}
            label={t("common.ratingLabel", { value: o.ratingAvg.toFixed(1) })}
            count={o.ratingCount}
            countLabel={t("common.reviews", { count: o.ratingCount })}
          />
        )}
        {o.description && <p className="line-clamp-3 text-sm text-ink-muted">{o.description}</p>}
        <div className="mt-auto space-y-1.5 text-sm">
          {o.languages.length > 0 && (
            <p className="flex items-center gap-1.5 text-ink-muted">
              <Languages className="h-4 w-4 shrink-0" aria-hidden />
              {o.languages.map((l) => t(`languages.${l}`)).join(", ")}
            </p>
          )}
          {o.nextAvailable && (
            <p className="flex items-center gap-1.5 text-ink-muted">
              <CalendarClock className="h-4 w-4 shrink-0" aria-hidden />
              {t("orgPublic.nextFree", { when: `${f.day(o.nextAvailable)} ${f.time(o.nextAvailable)}` })}
            </p>
          )}
          {o.fromPriceEtb != null && (
            <p className="font-semibold text-navy">
              {t("orgPublic.from", { price: f.money(o.fromPriceEtb, "ETB") })}
            </p>
          )}
        </div>
      </Card>
    </Link>
  );
}

export function OrganizationsPage() {
  const { t } = useTranslation();
  useSeo(t("orgPublic.listTitle"), t("orgPublic.listBody"));
  const [params, setParams] = useSearchParams();
  const urlQ = params.get("q") ?? "";
  const language = params.get("language") ?? "";
  const [q, setQ] = React.useState(urlQ);
  React.useEffect(() => setQ(urlQ), [urlQ]);
  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (!v) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };
  const list = useInfiniteQuery({
    queryKey: ["organizations", urlQ, language],
    queryFn: ({ pageParam }) =>
      api.get<Paginated<PublicOrgCardDto>>("/organizations", {
        ...(urlQ ? { q: urlQ } : {}),
        ...(language ? { language } : {}),
        page: pageParam,
        pageSize: PAGE_SIZE,
      }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;
  const filtered = !!urlQ || !!language;

  return (
    <div className="hc-container py-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-xl font-bold text-navy sm:text-2xl">{t("find.title")}</h1>
        <FindTabs />
      </div>
      <p className="mt-3 max-w-2xl text-ink-muted">{t("orgPublic.listBody")}</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchBar
          variant="pill"
          value={q}
          onChange={setQ}
          onSubmit={() => update({ q: q.trim() || null })}
          placeholder={t("orgPublic.searchPlaceholder")}
          placeholderShort={t("orgPublic.searchPlaceholder")}
          label={t("orgPublic.searchLabel")}
          className="w-full sm:max-w-sm"
        />
        <Select
          aria-label={t("find.language")}
          value={language}
          onChange={(e) => update({ language: e.target.value || null })}
          className="sm:w-56"
        >
          <option value="">{t("orgPublic.anyLanguage")}</option>
          {LANGUAGE_CODES.map((l) => (
            <option key={l} value={l}>
              {t(`languages.${l}`)}
            </option>
          ))}
        </Select>
      </div>

      <section aria-live="polite" aria-busy={list.isLoading} className="mt-5">
        <p className="mb-4 text-sm font-medium text-ink">
          {list.isLoading ? t("common.loading") : t("orgPublic.results", { count: total })}
        </p>
        {list.isLoading && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-48" />
            ))}
          </div>
        )}
        {list.isError && (
          <ErrorState
            title={t("common.errorTitle")}
            description={t("common.errorBody")}
            retryLabel={t("common.retry")}
            onRetry={() => void list.refetch()}
          />
        )}
        {list.isSuccess && items.length === 0 && (
          <EmptyState
            icon={filtered ? SearchX : Building2}
            title={filtered ? t("orgPublic.noMatch") : t("orgPublic.noneYet")}
            description={filtered ? undefined : t("orgPublic.noneYetBody")}
            action={
              filtered ? (
                <Button variant="secondary" onClick={() => update({ q: null, language: null })}>
                  {t("find.clearFilters")}
                </Button>
              ) : (
                <Button asChild variant="secondary">
                  <Link to="/find">{t("orgPublic.seePros")}</Link>
                </Button>
              )
            }
          />
        )}
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((o) => (
            <li key={o.id}>
              <OrgCard o={o} />
            </li>
          ))}
        </ul>
        {list.hasNextPage && (
          <div className="mt-6 text-center">
            <Button
              variant="secondary"
              onClick={() => list.fetchNextPage()}
              loading={list.isFetchingNextPage}
            >
              {t("find.loadMore")}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}

/** "YYYY-MM-DD" today in Addis Ababa */
const addisToday = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);

export function OrganizationPage() {
  const { slug } = useParams();
  const { t, i18n } = useTranslation();
  const f = useFormat();
  const q = useQuery({
    queryKey: ["organization", slug],
    queryFn: () => api.get<PublicOrgDto>(`/organizations/${slug}`),
    retry: (n, e) => (e as { status?: number }).status !== 404 && n < 2,
  });
  const o = q.data;
  useSeo(o?.name ?? t("orgPublic.listTitle"), o?.description ?? undefined);
  const durations = React.useMemo(
    () => [...new Set((o?.fees ?? []).map((x) => x.durationMinutes))].sort((a, b) => a - b),
    [o?.fees],
  );
  const [duration, setDuration] = React.useState<number | null>(null);
  const length = duration ?? (durations.includes(50) ? 50 : durations[0]) ?? null;
  const slots = useQuery({
    queryKey: ["org-slots", slug, length, i18n.language],
    queryFn: () =>
      api.get<{ days: SlotDayDto[] }>(`/organizations/${slug}/slots`, {
        from: addisToday(),
        days: 7,
        durationMinutes: length!,
      }),
    enabled: !!o && length != null,
  });

  if (q.isError)
    return (q.error as { status?: number }).status === 404 ? (
      <NotFoundPage />
    ) : (
      <ErrorState
        headingLevel={1}
        title={t("common.errorTitle")}
        description={t("common.errorBody")}
        retryLabel={t("common.retry")}
        onRetry={() => void q.refetch()}
      />
    );
  if (!o)
    return (
      <div className="hc-container space-y-4 py-8">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-40" />
      </div>
    );

  const next = (slots.data?.days ?? []).flatMap((d) => d.slots).slice(0, 8);
  const byType = new Map<string, OrgFeeDto[]>();
  for (const fee of o.fees) byType.set(fee.sessionType, [...(byType.get(fee.sessionType) ?? []), fee]);

  return (
    <div className="hc-container py-8">
      <Link to="/organizations" className="text-sm font-medium text-teal-dark underline">
        {t("orgPublic.back")}
      </Link>
      <div className="mt-4 flex items-start gap-4">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-teal-soft text-teal">
          <Building2 className="h-8 w-8" aria-hidden />
        </div>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-navy sm:text-3xl">{o.name}</h1>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Badge tone="teal" icon={BadgeCheck}>
              {t("orgPublic.checked")}
            </Badge>
            <Badge icon={Users}>{t("orgPublic.memberCount", { count: o.memberCount })}</Badge>
          </div>
          {o.reviewSummary.count > 0 && (
            <div className="mt-2">
              <Rating
                value={o.reviewSummary.average}
                label={t("common.ratingLabel", { value: o.reviewSummary.average.toFixed(1) })}
                count={o.reviewSummary.count}
                countLabel={t("common.reviews", { count: o.reviewSummary.count })}
              />
            </div>
          )}
        </div>
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {o.description && (
            <section>
              <h2 className="text-lg font-semibold text-navy">{t("orgPublic.about")}</h2>
              <p className="mt-2 whitespace-pre-line text-ink">{o.description}</p>
            </section>
          )}
          {o.languages.length > 0 && (
            <section>
              <h2 className="text-lg font-semibold text-navy">{t("orgPublic.languages")}</h2>
              <p className="mt-2 text-ink">{o.languages.map((l) => t(`languages.${l}`)).join(", ")}</p>
            </section>
          )}
          <section>
            <h2 className="text-lg font-semibold text-navy">{t("orgPublic.prices")}</h2>
            <p className="mt-1 text-sm text-ink-muted">{t("orgPublic.pricesNote")}</p>
            <ul className="mt-3 divide-y divide-line border border-line bg-surface">
              {[...byType.entries()].map(([type, fees]) => (
                <li key={type} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
                  <span className="font-medium text-navy">{t(`sessionTypes.${type}`)}</span>
                  <span className="text-sm text-ink">
                    {fees
                      .map(
                        (x) =>
                          `${t("orgFees.minutes", { count: x.durationMinutes })} · ${f.money(x.priceEtb, "ETB")}`,
                      )
                      .join("  ·  ")}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-navy">{t("orgPublic.howTitle")}</h2>
            <p className="mt-2 text-ink-muted">{t("orgPublic.howBody")}</p>
          </section>
          <section>
            <h2 className="text-lg font-semibold text-navy">{t("orgPublic.reviews")}</h2>
            <p className="mt-1 text-sm text-ink-muted">{t("orgPublic.reviewsNote")}</p>
            {o.latestReviews.length === 0 ? (
              <p className="mt-3 text-sm text-ink-muted">{t("profile.noReviews")}</p>
            ) : (
              <>
                {Object.keys(o.reviewSummary.tags).length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {Object.entries(o.reviewSummary.tags).map(([tag, n]) => (
                      <li
                        key={tag}
                        className="rounded-full border border-line bg-page/70 px-3 py-1 text-xs font-medium text-ink-muted"
                      >
                        {t(`review.tagNames.${tag}`)} · {n}
                      </li>
                    ))}
                  </ul>
                )}
                <ul className="mt-3 divide-y divide-line border border-line bg-surface px-4">
                  {o.latestReviews.map((r) => (
                    <li key={r.id} className="py-4">
                      <div className="flex items-center justify-between gap-2">
                        <Rating value={r.rating} label={t("common.ratingLabel", { value: r.rating })} />
                        <span className="text-xs text-ink-muted">{f.date(r.createdAt)}</span>
                      </div>
                      {r.text && <p className="mt-2 text-sm leading-relaxed text-ink">{r.text}</p>}
                      {r.reply && (
                        <div className="mt-3 border-l-2 border-teal bg-page/70 px-3.5 py-2.5 text-sm">
                          <p className="text-xs font-semibold text-navy">
                            {t("orgPublic.reply", { name: o.name })}
                          </p>
                          <p className="mt-1 text-ink">{r.reply}</p>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>

        <aside className="overflow-hidden border border-line bg-surface shadow-soft lg:sticky lg:top-24">
          <div className="flex items-center gap-2 bg-inverse px-5 py-3 text-inverse-fg">
            <CalendarClock className="h-4 w-4 text-teal" aria-hidden />
            <h2 className="text-base font-semibold text-white">{t("profile.nextSlots")}</h2>
          </div>
          <div className="space-y-4 p-5">
            {durations.length > 1 && (
              <div role="group" aria-label={t("orgPublic.length")} className="flex flex-wrap gap-1.5">
                {durations.map((m) => (
                  <Button
                    key={m}
                    size="sm"
                    variant={m === length ? "primary" : "secondary"}
                    aria-pressed={m === length}
                    className="rounded-full"
                    onClick={() => setDuration(m)}
                  >
                    <Clock className="h-3.5 w-3.5" aria-hidden />
                    {t("orgFees.minutes", { count: m })}
                  </Button>
                ))}
              </div>
            )}
            {slots.isLoading ? (
              <Skeleton className="h-24" />
            ) : slots.isError ? (
              <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted" role="alert">
                <span>{t("booking.slotsError")}</span>
                <Button variant="secondary" size="sm" onClick={() => void slots.refetch()}>
                  {t("common.retry")}
                </Button>
              </div>
            ) : next.length === 0 ? (
              <p className="text-sm text-ink-muted">{t("orgPublic.noFreeTimes")}</p>
            ) : (
              <ul className="grid grid-cols-2 gap-2">
                {next.map((s) => (
                  <li key={s.startsAt}>
                    <Link
                      to={`/organizations/${o.slug}/book?len=${length}&start=${encodeURIComponent(s.startsAt)}`}
                      className="block border border-line bg-page/50 px-2 py-2 text-center text-sm transition-colors hover:border-teal hover:bg-teal-soft/50"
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
            <Button asChild size="lg" className="w-full rounded-full">
              <Link to={`/organizations/${o.slug}/book${length ? `?len=${length}` : ""}`}>
                {t("orgBooking.book")}
              </Link>
            </Button>
            <p className="text-xs text-ink-muted">{t("orgBooking.whoNote")}</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
