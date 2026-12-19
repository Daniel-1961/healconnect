// Organizations in Find (stage O4): the list and each organization's public page. Members stay private; clients
// see approved, live organizations, their prices and their free times, and book them (stage O5).
import {
  LANGUAGE_CODES,
  ORG_SESSION_TYPES,
  type OrgFeeDto,
  type Paginated,
  type PublicOrgCardDto,
  type PublicOrgDto,
  type SessionType,
  type SlotDayDto,
} from "@healconnect/shared";
import {
  Button,
  Drawer,
  EmptyState,
  ErrorState,
  FilterChecklist,
  FilterSection,
  FilterSidebar,
  PriceTag,
  Rating,
  SearchBar,
  Select,
  Skeleton,
  sessionTypeIcons,
} from "@healconnect/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  BadgeCheck,
  Building2,
  CalendarClock,
  Clock,
  Globe,
  MessageSquare,
  SearchX,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Users,
  X,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { NotFoundPage } from "../../pages/NotFoundPage";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { useSeo } from "../../lib/seo";

const LIST_KEYS = ["sessionType", "language"] as const;
const PAGE_SIZE = 12;

function OrgCard({ o }: { o: PublicOrgCardDto }) {
  const { t } = useTranslation();
  const f = useFormat();
  const languageLabels = o.languages.map((l) => t(`languages.${l}`, { defaultValue: l }));

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-none border border-line bg-surface shadow-soft transition focus-within:ring-2 focus-within:ring-teal focus-within:ring-offset-2 focus-within:ring-offset-page hover:border-teal/40 hover:shadow-lift">
      {/* Curved top credential banner matching ProfessionalCard */}
      <div className="relative bg-inverse px-4 pb-6 pt-2 text-center text-inverse-fg">
        <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium tracking-wide text-inverse-fg">
          <BadgeCheck className="h-3 w-3" aria-hidden />
          {t("orgPublic.checked")}
        </span>
        <svg
          viewBox="0 0 400 28"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-5 w-full"
        >
          <path d="M0,10 C110,26 250,0 400,14 L400,28 L0,28 Z" className="fill-teal/45" />
          <path d="M0,16 C130,30 265,4 400,18 L400,28 L0,28 Z" className="fill-surface" />
        </svg>
      </div>

      {/* Framed emblem overlapping curved header */}
      <div className="relative z-10 -mt-7 flex justify-center">
        <div className="flex h-14 w-14 items-center justify-center border-[3px] border-surface bg-teal-soft text-teal shadow-soft">
          <Building2 className="h-7 w-7" aria-hidden />
        </div>
      </div>

      {/* Centered identity & rating */}
      <div className="px-4 pt-1.5 text-center">
        <h3 className="text-base font-bold leading-snug text-navy">
          <Link
            to={`/organizations/${o.slug}`}
            className="block truncate after:absolute after:inset-0 after:rounded-none focus:outline-none"
          >
            {o.name}
          </Link>
        </h3>
        {o.ratingCount > 0 && (
          <div className="mt-0.5 flex justify-center">
            <Rating
              value={o.ratingAvg}
              count={o.ratingCount}
              size={14}
              label={t("common.ratingLabel", { value: o.ratingAvg.toFixed(1) })}
              countLabel={t("common.reviews", { count: o.ratingCount })}
            />
          </div>
        )}
      </div>

      {/* Details body */}
      <div className="flex flex-1 flex-col px-4 pb-2.5 pt-2">
        {o.description && (
          <p className="line-clamp-3 text-center text-xs leading-relaxed text-ink-muted">{o.description}</p>
        )}

        {languageLabels.length > 0 && (
          <div className="mt-2.5 flex items-center gap-1.5 border-t border-line/70 pt-2 text-xs text-ink-muted">
            <Globe className="h-3.5 w-3.5 shrink-0 text-teal-dark" aria-hidden />
            <span className="truncate">{languageLabels.join(", ")}</span>
          </div>
        )}

        {o.sessionTypes.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1" aria-label={t("find.sessionType")}>
            {o.sessionTypes.map((st) => {
              const Icon = sessionTypeIcons[st as keyof typeof sessionTypeIcons];
              return (
                <li
                  key={st}
                  className="inline-flex items-center gap-1 rounded-sm border border-line bg-page/70 px-1.5 py-0.5 text-[11px] font-medium text-ink"
                >
                  {Icon && <Icon className="h-3 w-3 shrink-0 text-ink-muted" aria-hidden />}
                  <span>{t(`sessionTypes.${st}`, { defaultValue: st })}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Price & availability footer + credential bottom strip */}
      <div className="mt-auto border-t border-line bg-page/50 px-4 py-2">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <PriceTag amount={o.fromPriceEtb} currency="ETB" prefix={t("common.from")} className="text-sm" />
          {o.nextAvailable && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
              <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {`${f.day(o.nextAvailable)} ${f.time(o.nextAvailable)}`}
            </span>
          )}
        </div>
      </div>
      <div className="h-0.5 w-full bg-teal" aria-hidden />
      <div className="h-1.5 w-full bg-inverse" aria-hidden />
    </article>
  );
}

function OrgCardSkeleton() {
  return (
    <div
      className="flex h-full flex-col overflow-hidden rounded-none border border-line bg-surface shadow-soft"
      aria-hidden
    >
      <div className="h-12 bg-line/40" />
      <div className="-mt-7 flex justify-center">
        <div className="hc-skeleton h-14 w-14 rounded-none border-[3px] border-surface" />
      </div>
      <div className="flex flex-col items-center space-y-1.5 px-4 pt-2">
        <div className="hc-skeleton h-4 w-2/3" />
        <div className="hc-skeleton h-3.5 w-1/3" />
      </div>
      <div className="space-y-2 px-4 py-3">
        <div className="hc-skeleton h-3 w-full" />
        <div className="hc-skeleton h-3 w-5/6" />
        <div className="flex gap-1 pt-1">
          <div className="hc-skeleton h-5 w-14 rounded-sm" />
          <div className="hc-skeleton h-5 w-14 rounded-sm" />
        </div>
      </div>
      <div className="mt-auto flex justify-between border-t border-line bg-page/50 px-4 py-2">
        <div className="hc-skeleton h-4 w-1/4" />
        <div className="hc-skeleton h-4 w-1/3" />
      </div>
      <div className="h-1.5 w-full bg-line/50" />
    </div>
  );
}

export function OrganizationsPage() {
  const { t } = useTranslation();
  useSeo(t("orgPublic.listTitle"), t("orgPublic.listBody"));
  const [params, setParams] = useSearchParams();
  const [drawer, setDrawer] = React.useState(false);
  const urlQ = params.get("q") ?? "";
  const urlLanguage = params.get("language") ?? "";
  const urlSessionType = params.get("sessionType") ?? "";
  const urlMinRating = params.get("minRating") ?? "";
  const urlSort = params.get("sort") ?? "";
  const [q, setQ] = React.useState(urlQ);
  React.useEffect(() => setQ(urlQ), [urlQ]);

  const update = React.useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params);
      for (const [k, v] of Object.entries(patch)) {
        if (!v) next.delete(k);
        else next.set(k, v);
      }
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  const toggleList = (key: (typeof LIST_KEYS)[number], value: string) => {
    const cur = (params.get(key) ?? "").split(",").filter(Boolean);
    const nextVals = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value];
    update({ [key]: nextVals.join(",") || null });
  };

  const clearFilters = () => {
    const next = new URLSearchParams();
    if (urlQ) next.set("q", urlQ);
    if (urlSort) next.set("sort", urlSort);
    setParams(next, { replace: true });
  };

  const getList = (k: string) => (params.get(k) ?? "").split(",").filter(Boolean);
  const activeChips: { id: string; label: string; onRemove: () => void }[] = [];
  for (const v of getList("sessionType")) {
    activeChips.push({
      id: `sessionType:${v}`,
      label: t(`sessionTypes.${v}`, { defaultValue: v }),
      onRemove: () => toggleList("sessionType", v),
    });
  }
  for (const v of getList("language")) {
    activeChips.push({
      id: `language:${v}`,
      label: t(`languages.${v}`, { defaultValue: v }),
      onRemove: () => toggleList("language", v),
    });
  }
  if (urlMinRating === "4") {
    activeChips.push({
      id: "minRating",
      label: t("find.minRating"),
      onRemove: () => update({ minRating: null }),
    });
  }
  const activeCount = activeChips.length;

  const list = useInfiniteQuery({
    queryKey: ["organizations", urlQ, urlLanguage, urlSessionType, urlMinRating, urlSort],
    queryFn: ({ pageParam }) =>
      api.get<Paginated<PublicOrgCardDto>>("/organizations", {
        ...(urlQ ? { q: urlQ } : {}),
        ...(urlLanguage ? { language: urlLanguage } : {}),
        ...(urlSessionType ? { sessionType: urlSessionType } : {}),
        ...(urlMinRating ? { minRating: urlMinRating } : {}),
        ...(urlSort ? { sort: urlSort } : {}),
        page: pageParam,
        pageSize: PAGE_SIZE,
      }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;
  const filtered = !!urlQ || activeCount > 0;

  const renderFilters = (embedded: boolean) => (
    <OrgFilters
      selectedSessionTypes={getList("sessionType")}
      selectedLanguages={getList("language")}
      minRatingActive={urlMinRating === "4"}
      onToggleList={toggleList}
      onToggleMinRating={() => update({ minRating: urlMinRating === "4" ? null : "4" })}
      onClearSection={(k) => update({ [k]: null })}
      activeCount={activeCount}
      clearFilters={clearFilters}
      embedded={embedded}
    />
  );

  return (
    <div className="w-full lg:grid lg:grid-cols-[276px_1fr]">
      <aside
        className="hidden border-r border-white/15 bg-[#243E54] text-white dark:bg-[#162330] lg:block"
        aria-label={t("find.filters")}
      >
        <div className="sticky top-16 max-h-[calc(100vh-4rem)] overflow-y-auto">{renderFilters(false)}</div>
      </aside>

      <div className="min-w-0 px-4 py-5 sm:px-6 lg:px-7 lg:py-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="text-xl font-bold text-navy sm:text-2xl">{t("orgPublic.listTitle")}</h1>
          <SearchBar
            variant="pill"
            value={q}
            onChange={setQ}
            onSubmit={() => update({ q: q.trim() || null })}
            placeholder={t("orgPublic.searchPlaceholder")}
            placeholderShort={t("orgPublic.searchPlaceholder")}
            label={t("orgPublic.searchLabel")}
            className="w-full sm:max-w-xs md:max-w-sm"
          />
        </div>
        <p className="mt-2 max-w-2xl text-sm text-ink-muted">{t("orgPublic.listBody")}</p>

        <section aria-live="polite" aria-busy={list.isLoading} className="mt-5 min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-medium text-ink">
              {list.isLoading ? t("common.loading") : t("orgPublic.results", { count: total })}
            </p>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" className="lg:hidden" onClick={() => setDrawer(true)}>
                <SlidersHorizontal className="h-4 w-4" aria-hidden />
                {t("find.filters")}
                {activeCount > 0 && (
                  <span className="rounded-full bg-teal px-2 text-xs text-on-teal">{activeCount}</span>
                )}
              </Button>
              <label className="sr-only" htmlFor="org-sort">
                {t("find.sort")}
              </label>
              <Select
                id="org-sort"
                value={urlSort || "best"}
                onChange={(e) => update({ sort: e.target.value === "best" ? null : e.target.value })}
                className="text-sm"
              >
                <option value="best">{t("find.sortBest")}</option>
                <option value="price_asc">{t("find.sortPriceAsc")}</option>
                <option value="price_desc">{t("find.sortPriceDesc")}</option>
                <option value="rating">{t("find.sortRating")}</option>
              </Select>
            </div>
          </div>

          {activeChips.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-1.5">
              {activeChips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={chip.onRemove}
                  aria-label={t("find.removeFilter", { label: chip.label })}
                  className="relative inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-page before:absolute before:-inset-x-0.5 before:-inset-y-1.5 before:content-['']"
                >
                  <span>{chip.label}</span>
                  <X className="h-3.5 w-3.5 text-ink-muted" aria-hidden />
                </button>
              ))}
              <button
                type="button"
                onClick={clearFilters}
                className="relative px-2 py-1 text-xs font-medium text-teal-dark hover:underline lg:hidden before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-['']"
              >
                {t("find.clearFilters")}
              </button>
            </div>
          )}

          {list.isLoading && (
            <div className="grid grid-cols-1 gap-x-8 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:gap-x-10">
              {Array.from({ length: 3 }, (_, i) => (
                <OrgCardSkeleton key={i} />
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
              description={filtered ? t("find.emptyBody") : t("orgPublic.noneYetBody")}
              action={
                filtered ? (
                  <Button
                    variant="secondary"
                    onClick={() => update({ q: null, language: null, sessionType: null, minRating: null })}
                  >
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
          <ul className="grid grid-cols-1 gap-x-8 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:gap-x-10">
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

      <Drawer
        open={drawer}
        onOpenChange={setDrawer}
        title={t("find.filters")}
        closeLabel={t("common.close")}
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={clearFilters} disabled={activeCount === 0}>
              {t("find.clearFilters")}
            </Button>
            <Button className="flex-1" onClick={() => setDrawer(false)}>
              {t("find.showResults")} ({total})
            </Button>
          </div>
        }
      >
        {renderFilters(true)}
      </Drawer>
    </div>
  );
}

function OrgFilters({
  selectedSessionTypes,
  selectedLanguages,
  minRatingActive,
  onToggleList,
  onToggleMinRating,
  onClearSection,
  activeCount,
  clearFilters,
  embedded,
}: {
  selectedSessionTypes: string[];
  selectedLanguages: string[];
  minRatingActive: boolean;
  onToggleList: (key: (typeof LIST_KEYS)[number], v: string) => void;
  onToggleMinRating: () => void;
  onClearSection: (key: string) => void;
  activeCount: number;
  clearFilters: () => void;
  embedded: boolean;
}) {
  const { t } = useTranslation();
  return (
    <FilterSidebar
      title={t("find.filters")}
      activeCount={activeCount}
      clearAllLabel={t("find.clearFilters")}
      onClearAll={clearFilters}
      embedded={embedded}
      docked={!embedded}
      className={!embedded ? "bg-transparent" : undefined}
    >
      <FilterSection
        title={t("find.sessionType")}
        activeCount={selectedSessionTypes.length}
        clearLabel={t("find.clearSection")}
        onClear={() => onClearSection("sessionType")}
        defaultOpen
      >
        <FilterChecklist
          label={t("find.sessionType")}
          options={ORG_SESSION_TYPES.map((v) => ({ value: v, label: t(`sessionTypes.${v}`) }))}
          selected={selectedSessionTypes}
          onToggle={(v) => onToggleList("sessionType", v)}
          emptyLabel={t("find.noMatches")}
        />
      </FilterSection>

      <FilterSection
        title={t("find.language")}
        activeCount={selectedLanguages.length}
        clearLabel={t("find.clearSection")}
        onClear={() => onClearSection("language")}
        defaultOpen
      >
        <FilterChecklist
          label={t("find.language")}
          options={LANGUAGE_CODES.map((v) => ({ value: v, label: t(`languages.${v}`) }))}
          selected={selectedLanguages}
          onToggle={(v) => onToggleList("language", v)}
          emptyLabel={t("find.noMatches")}
        />
      </FilterSection>

      <FilterSection
        title={t("find.availabilityAndRating")}
        activeCount={minRatingActive ? 1 : 0}
        clearLabel={t("find.clearSection")}
        onClear={() => onClearSection("minRating")}
        defaultOpen
      >
        <FilterChecklist
          label={t("find.availabilityAndRating")}
          options={[{ value: "minRating", label: t("find.minRating") }]}
          selected={minRatingActive ? ["minRating"] : []}
          onToggle={onToggleMinRating}
          emptyLabel={t("find.noMatches")}
        />
      </FilterSection>
    </FilterSidebar>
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
      <div className="hc-container space-y-6 pb-10 pt-6 sm:pt-8">
        <Skeleton className="h-56 w-full rounded-none" />
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="space-y-4">
            <Skeleton className="h-44 rounded-none" />
            <Skeleton className="h-36 rounded-none" />
          </div>
          <Skeleton className="h-80 rounded-none" />
        </div>
      </div>
    );

  const next = (slots.data?.days ?? []).flatMap((d) => d.slots).slice(0, 6);
  const byType = new Map<SessionType, OrgFeeDto[]>();
  for (const fee of o.fees) {
    const arr = byType.get(fee.sessionType) ?? [];
    arr.push(fee);
    arr.sort((a, b) => a.durationMinutes - b.durationMinutes);
    byType.set(fee.sessionType, arr);
  }
  const languageNames = o.languages.map((l) => t(`languages.${l}`, { defaultValue: l })).join(", ");

  return (
    <div className="hc-container pb-16 pt-6 sm:pt-8 lg:pb-12">
      <div className="mb-4">
        <Link to="/organizations" className="text-sm font-medium text-teal-dark hover:underline">
          ← {t("orgPublic.back")}
        </Link>
      </div>

      {/* Top split-panel hero card matching ProfilePage */}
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
                  {t("orgPublic.checked")}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-teal px-2.5 py-0.5 text-xs font-semibold text-on-teal">
                  <Users className="h-3.5 w-3.5" aria-hidden />
                  {t("orgPublic.memberCount", { count: o.memberCount })}
                </span>
              </div>

              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">{o.name}</h1>

              <ul className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-white/85 sm:justify-start">
                {languageNames && (
                  <li className="inline-flex items-center gap-1.5">
                    <Globe className="h-4 w-4 shrink-0 text-teal" aria-hidden />
                    <span>{languageNames}</span>
                  </li>
                )}
                {o.fromPriceEtb != null && (
                  <li className="inline-flex items-center gap-1.5 font-medium text-white">
                    <span>{t("orgPublic.from", { price: f.money(o.fromPriceEtb, "ETB") })}</span>
                  </li>
                )}
              </ul>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5 sm:mt-0 sm:shrink-0">
              <Button asChild size="sm" className="rounded-full px-5 sm:min-w-[164px]">
                <Link to={`/organizations/${o.slug}/book${length ? `?len=${length}` : ""}`}>
                  {t("orgBooking.book")}
                </Link>
              </Button>
            </div>
          </div>
        </div>

        <div className="grid sm:grid-cols-[248px_1fr] md:grid-cols-[272px_1fr]">
          {/* Left stats column with overlapping framed emblem */}
          <div className="relative bg-surface px-4 pb-5 pt-2 text-center sm:px-5 sm:pb-6">
            <div className="relative z-10 mx-auto -mt-14 flex h-24 w-24 items-center justify-center rounded-full border-4 border-surface bg-teal-soft text-teal ring-2 ring-teal shadow-lift sm:-mt-20 sm:h-28 sm:w-28">
              <Building2 className="h-10 w-10 sm:h-12 sm:w-12" aria-hidden />
            </div>

            <dl className="mt-4 grid grid-cols-3 divide-x divide-line text-center">
              <div className="px-1">
                <dt className="flex items-center justify-center gap-1 text-[11px] font-medium text-ink-muted">
                  <Star className="h-3 w-3 shrink-0 fill-rating text-rating" aria-hidden />
                  <span className="truncate">{t("find.sortRating")}</span>
                </dt>
                <dd className="mt-1 text-base font-bold text-navy">
                  {o.reviewSummary.count > 0 ? o.reviewSummary.average.toFixed(1) : "–"}
                </dd>
              </div>
              <div className="px-1">
                <dt className="flex items-center justify-center gap-1 text-[11px] font-medium text-ink-muted">
                  <MessageSquare className="h-3 w-3 shrink-0 text-teal" aria-hidden />
                  <span className="truncate">{t("orgPublic.reviews")}</span>
                </dt>
                <dd className="mt-1 text-base font-bold text-navy">{o.reviewSummary.count}</dd>
              </div>
              <div className="px-1">
                <dt className="flex items-center justify-center gap-1 text-[11px] font-medium text-ink-muted">
                  <Users className="h-3 w-3 shrink-0 text-teal" aria-hidden />
                  <span className="truncate">{t("orgPublic.tabPros")}</span>
                </dt>
                <dd className="mt-1 text-base font-bold text-navy">{o.memberCount}</dd>
              </div>
            </dl>
          </div>

          {/* Right dark about panel */}
          <div className="flex flex-col justify-between bg-[#1B2C3B] px-6 py-5 text-white/90 dark:bg-[#101B26] sm:px-7 sm:py-6">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-white/60">
                {t("orgPublic.about")}
              </h2>
              {o.description ? (
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-white/90 sm:text-base">
                  {o.description}
                </p>
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-white/75">{t("orgPublic.listBody")}</p>
              )}
            </div>
            <p className="mt-4 flex items-center gap-2 border-t border-white/10 pt-3 text-xs text-white/75">
              <ShieldCheck className="h-4 w-4 shrink-0 text-teal" aria-hidden />
              <span>{t("orgPublic.howBody")}</span>
            </p>
          </div>
        </div>
      </section>

      {/* Main content + booking sidebar */}
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <section className="overflow-hidden rounded-none border border-line bg-surface shadow-soft">
            <div className="border-b border-line bg-page/60 px-5 py-3">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-navy">
                {t("orgPublic.prices")}
              </h2>
            </div>
            <div className="p-5">
              <p className="mb-3 text-sm text-ink-muted">{t("orgPublic.pricesNote")}</p>
              <div className="divide-y divide-line border border-line">
                {[...byType.entries()].map(([type, fees]) => {
                  const Icon = sessionTypeIcons[type as keyof typeof sessionTypeIcons];
                  return (
                    <div key={type} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <span className="inline-flex items-center gap-2.5 text-sm font-semibold text-navy">
                        {Icon && (
                          <span className="flex h-8 w-8 items-center justify-center rounded-sm bg-teal-soft text-teal">
                            <Icon className="h-4 w-4" aria-hidden />
                          </span>
                        )}
                        {t(`sessionTypes.${type}`)}
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {fees.map((x) => (
                          <span
                            key={`${type}-${x.durationMinutes}`}
                            className="inline-flex items-center gap-1.5 border border-line bg-page/60 px-3 py-1 text-xs font-medium text-ink"
                          >
                            <span className="text-ink-muted">
                              {t("orgFees.minutes", { count: x.durationMinutes })}
                            </span>
                            <strong className="font-bold text-navy">{f.money(x.priceEtb, "ETB")}</strong>
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="overflow-hidden rounded-none border border-line bg-surface shadow-soft">
            <div className="border-b border-line bg-page/60 px-5 py-3">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-navy">
                {t("orgPublic.howTitle")}
              </h2>
            </div>
            <div className="p-5">
              <p className="text-sm leading-relaxed text-ink">{t("orgPublic.howBody")}</p>
            </div>
          </section>

          <section className="overflow-hidden rounded-none border border-line bg-surface shadow-soft">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-page/60 px-5 py-3">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-navy">
                {t("orgPublic.reviews")}
              </h2>
              {o.reviewSummary.count > 0 && (
                <Rating
                  value={o.reviewSummary.average}
                  label={t("common.ratingLabel", { value: o.reviewSummary.average.toFixed(1) })}
                  count={o.reviewSummary.count}
                  countLabel={t("common.reviews", { count: o.reviewSummary.count })}
                />
              )}
            </div>
            <div className="p-5">
              <p className="text-xs text-ink-muted">{t("orgPublic.reviewsNote")}</p>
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
                          {t(`review.tagNames.${tag}`, { defaultValue: tag })} · {n}
                        </li>
                      ))}
                    </ul>
                  )}
                  <ul className="mt-4 divide-y divide-line border-t border-line">
                    {o.latestReviews.map((r) => (
                      <li key={r.id} className="py-4 first:pt-4 last:pb-0">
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
            </div>
          </section>
        </div>

        <aside className="overflow-hidden rounded-none border border-line bg-surface shadow-soft lg:sticky lg:top-24">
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
