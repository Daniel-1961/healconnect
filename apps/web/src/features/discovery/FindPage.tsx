// Find professionals. Collapsible sidebar filters on desktop, same sections in a drawer on mobile. State lives in the URL.
import {
  CITIES,
  GENDERS,
  LANGUAGE_CODES,
  type Paginated,
  PROFESSIONAL_TYPES,
  type ProfessionalCardDto,
  SESSION_TYPES,
} from "@healconnect/shared";
import {
  Alert,
  Button,
  Drawer,
  EmptyState,
  ErrorState,
  FilterChecklist,
  FilterSection,
  FilterSegmentedControl,
  FilterSidebar,
  Input,
  ProfessionalCard,
  ProfessionalCardSkeleton,
  SearchBar,
  Select,
  Skeleton,
} from "@healconnect/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { HeartHandshake, SearchX, SlidersHorizontal, X } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useSeo } from "../../lib/seo";
import { FindTabs } from "./OrganizationPages";
import { setCurrencyPref, useCurrency, useProCardProps } from "./useProCard";

const LIST_KEYS = ["type", "sessionType", "language", "specialization"] as const;
const PAGE_SIZE = 12;

export default function FindPage() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [drawer, setDrawer] = React.useState(false);
  const urlQ = params.get("q") ?? "";
  const [q, setQ] = React.useState(urlQ);
  React.useEffect(() => {
    setQ(urlQ);
  }, [urlQ]);
  const defaultCurrency = useCurrency();
  const currency = (params.get("currency") as "ETB" | "USD" | null) ?? defaultCurrency;
  const toCard = useProCardProps();
  useSeo(t("find.title"));

  const query = Object.fromEntries([...params.entries()].filter(([, v]) => v !== ""));
  const list = useInfiniteQuery({
    // Cards carry translated specialty names, so the language is part of the key
    queryKey: ["professionals", query, currency, i18n.language],
    queryFn: ({ pageParam }) =>
      api.get<Paginated<ProfessionalCardDto>>("/professionals", {
        ...query,
        currency,
        page: pageParam,
        pageSize: PAGE_SIZE,
      }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;

  const specs = useQuery({
    // The language is in the key, so names switch when the language does (WEB-24)
    queryKey: ["specializations", i18n.language],
    queryFn: () => api.get<{ slug: string; name: string }[]>("/specializations"),
    staleTime: 300_000,
  });

  const update = React.useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params);
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === "") next.delete(k);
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

  // The sponsor programme is not a filter people set here: "Clear all" keeps it, and the banner removes it
  const KEEP = ["q", "sort", "currency", "program"];
  const program = params.get("program");
  // One "Clear all" for both buttons: removes the filters, keeps the search text, sort and currency (WEB-24)
  const clearFilters = () => {
    const next = new URLSearchParams();
    for (const k of KEEP) if (params.get(k)) next.set(k, params.get(k)!);
    setParams(next, { replace: true });
  };

  const getList = (k: string) => (params.get(k) ?? "").split(",").filter(Boolean);
  const specNameBySlug = React.useMemo(
    () => new Map((specs.data ?? []).map((s) => [s.slug, s.name])),
    [specs.data],
  );

  const activeChips: { id: string; label: string; onRemove: () => void }[] = [];
  for (const v of getList("type")) {
    activeChips.push({ id: `type:${v}`, label: t(`types.${v}`), onRemove: () => toggleList("type", v) });
  }
  for (const v of getList("sessionType")) {
    activeChips.push({
      id: `sessionType:${v}`,
      label: t(`sessionTypes.${v}`),
      onRemove: () => toggleList("sessionType", v),
    });
  }
  for (const v of getList("language")) {
    activeChips.push({
      id: `language:${v}`,
      label: t(`languages.${v}`),
      onRemove: () => toggleList("language", v),
    });
  }
  for (const v of getList("specialization")) {
    activeChips.push({
      id: `specialization:${v}`,
      label: specNameBySlug.get(v) ?? v,
      onRemove: () => toggleList("specialization", v),
    });
  }
  const activeCity = params.get("city");
  if (activeCity) {
    activeChips.push({ id: `city:${activeCity}`, label: activeCity, onRemove: () => update({ city: null }) });
  }
  const activeGender = params.get("gender");
  if (activeGender) {
    activeChips.push({
      id: `gender:${activeGender}`,
      label: t(`genders.${activeGender}`),
      onRemove: () => update({ gender: null }),
    });
  }
  const activeMinFee = params.get("minFee");
  const activeMaxFee = params.get("maxFee");
  if (activeMinFee || activeMaxFee) {
    const range =
      activeMinFee && activeMaxFee
        ? `${activeMinFee}–${activeMaxFee}`
        : activeMinFee
          ? `≥ ${activeMinFee}`
          : `≤ ${activeMaxFee}`;
    activeChips.push({
      id: "fee",
      label: `${currency} ${range}`,
      onRemove: () => update({ minFee: null, maxFee: null }),
    });
  }
  if (params.get("availableToday") === "true") {
    activeChips.push({
      id: "availableToday",
      label: t("find.availableToday"),
      onRemove: () => update({ availableToday: null }),
    });
  }
  if (params.get("minRating") === "4") {
    activeChips.push({
      id: "minRating",
      label: t("find.minRating"),
      onRemove: () => update({ minRating: null }),
    });
  }
  if (params.get("acceptsAbroad") === "true") {
    activeChips.push({
      id: "acceptsAbroad",
      label: t("find.acceptsAbroad"),
      onRemove: () => update({ acceptsAbroad: null }),
    });
  }

  const activeCount = activeChips.length;

  const renderFilters = (embedded: boolean) => (
    <Filters
      params={params}
      update={update}
      toggleList={toggleList}
      currency={currency}
      activeCount={activeCount}
      clearFilters={clearFilters}
      specs={specs.data}
      specsLoading={specs.isLoading}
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
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="text-xl font-bold text-navy sm:text-2xl">{t("find.title")}</h1>
            <FindTabs />
          </div>
          <SearchBar
            variant="pill"
            value={q}
            onChange={setQ}
            onSubmit={() => update({ q: q.trim() || null })}
            placeholder={t("home.searchPlaceholder")}
            placeholderShort={t("home.searchPlaceholderShort")}
            label={t("home.searchLabel")}
            className="w-full sm:max-w-xs md:max-w-sm"
          />
        </div>

        {program && (
          <Alert tone="info" icon={HeartHandshake} className="mt-4">
            <p>{t("sponsor.filteredNote")}</p>
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => update({ program: null })}>
              {t("sponsor.showEveryone")}
            </Button>
          </Alert>
        )}

        <section aria-live="polite" aria-busy={list.isLoading} className="mt-5 min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-medium text-ink">
              {list.isLoading ? t("common.loading") : t("find.results", { count: total })}
            </p>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" className="lg:hidden" onClick={() => setDrawer(true)}>
                <SlidersHorizontal className="h-4 w-4" aria-hidden />
                {t("find.filters")}
                {activeCount > 0 && (
                  <span className="rounded-full bg-teal px-2 text-xs text-on-teal">{activeCount}</span>
                )}
              </Button>
              <label className="sr-only" htmlFor="sort">
                {t("find.sort")}
              </label>
              <Select
                id="sort"
                value={params.get("sort") ?? "best"}
                onChange={(e) => update({ sort: e.target.value === "best" ? null : e.target.value })}
                className="text-sm"
              >
                <option value="best">{t("find.sortBest")}</option>
                <option value="price_asc">{t("find.sortPriceAsc")}</option>
                <option value="price_desc">{t("find.sortPriceDesc")}</option>
                <option value="rating">{t("find.sortRating")}</option>
                <option value="next_available">{t("find.sortNext")}</option>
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
                <ProfessionalCardSkeleton key={i} />
              ))}
            </div>
          )}
          {list.isError && (
            <ErrorState
              title={t("common.errorTitle")}
              description={t("common.errorBody")}
              retryLabel={t("common.retry")}
              onRetry={() => list.refetch()}
            />
          )}
          {list.isSuccess && items.length === 0 && (
            <EmptyState
              icon={SearchX}
              title={t("find.emptyTitle")}
              description={t("find.emptyBody")}
              action={
                activeCount > 0 && (
                  <Button variant="secondary" onClick={clearFilters}>
                    {t("find.clearFilters")}
                  </Button>
                )
              }
            />
          )}
          <ul className="grid grid-cols-1 gap-x-8 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:gap-x-10">
            {items.map((p) => (
              <li key={p.id}>
                <ProfessionalCard
                  {...toCard(p, currency)}
                  note={program ? t("sponsor.coveredNote") : undefined}
                />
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

function Filters({
  params,
  update,
  toggleList,
  currency,
  activeCount,
  clearFilters,
  specs,
  specsLoading,
  embedded,
}: {
  params: URLSearchParams;
  update: (p: Record<string, string | null>) => void;
  toggleList: (key: (typeof LIST_KEYS)[number], v: string) => void;
  currency: "ETB" | "USD";
  activeCount: number;
  clearFilters: () => void;
  specs?: { slug: string; name: string }[];
  specsLoading: boolean;
  embedded: boolean;
}) {
  const { t } = useTranslation();
  const list = (k: string) => (params.get(k) ?? "").split(",").filter(Boolean);

  const selectedTypes = list("type");
  const selectedSessionTypes = list("sessionType");
  const selectedLanguages = list("language");
  const selectedSpecs = list("specialization");
  const selectedCity = params.get("city");
  const selectedGender = params.get("gender");

  const urlMinFee = params.get("minFee") ?? "";
  const urlMaxFee = params.get("maxFee") ?? "";
  const [minDraft, setMinDraft] = React.useState(urlMinFee);
  const [maxDraft, setMaxDraft] = React.useState(urlMaxFee);
  React.useEffect(() => {
    setMinDraft(urlMinFee);
  }, [urlMinFee]);
  React.useEffect(() => {
    setMaxDraft(urlMaxFee);
  }, [urlMaxFee]);

  const feeDebounceRef = React.useRef<number | null>(null);
  const scheduleFeeUpdate = (key: "minFee" | "maxFee", raw: string) => {
    if (feeDebounceRef.current) window.clearTimeout(feeDebounceRef.current);
    feeDebounceRef.current = window.setTimeout(() => {
      const cleaned = raw.trim();
      update({ [key]: cleaned || null });
    }, 450);
  };
  const commitFeeNow = (key: "minFee" | "maxFee", raw: string) => {
    if (feeDebounceRef.current) {
      window.clearTimeout(feeDebounceRef.current);
      feeDebounceRef.current = null;
    }
    const cleaned = raw.trim();
    if ((params.get(key) ?? "") !== cleaned) {
      update({ [key]: cleaned || null });
    }
  };
  React.useEffect(
    () => () => {
      if (feeDebounceRef.current) window.clearTimeout(feeDebounceRef.current);
    },
    [],
  );

  const availabilitySelected = [
    ...(params.get("availableToday") === "true" ? ["availableToday"] : []),
    ...(params.get("minRating") === "4" ? ["minRating"] : []),
    ...(params.get("acceptsAbroad") === "true" ? ["acceptsAbroad"] : []),
  ];

  const toggleAvailability = (key: string) => {
    if (key === "availableToday") {
      update({ availableToday: params.get("availableToday") === "true" ? null : "true" });
    } else if (key === "minRating") {
      update({ minRating: params.get("minRating") === "4" ? null : "4" });
    } else if (key === "acceptsAbroad") {
      update({ acceptsAbroad: params.get("acceptsAbroad") === "true" ? null : "true" });
    }
  };

  const clearLabel = t("find.clearSection");
  const feeActiveCount = (urlMinFee ? 1 : 0) + (urlMaxFee ? 1 : 0);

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
        title={t("find.type")}
        defaultOpen
        activeCount={selectedTypes.length}
        clearLabel={clearLabel}
        onClear={() => update({ type: null })}
      >
        <FilterChecklist
          label={t("find.type")}
          selected={selectedTypes}
          onToggle={(v) => toggleList("type", v)}
          options={PROFESSIONAL_TYPES.map((v) => ({ value: v, label: t(`types.${v}`) }))}
        />
      </FilterSection>

      <FilterSection
        title={t("find.sessionType")}
        defaultOpen
        activeCount={selectedSessionTypes.length}
        clearLabel={clearLabel}
        onClear={() => update({ sessionType: null })}
      >
        <FilterChecklist
          label={t("find.sessionType")}
          selected={selectedSessionTypes}
          onToggle={(v) => toggleList("sessionType", v)}
          options={SESSION_TYPES.map((v) => ({ value: v, label: t(`sessionTypes.${v}`) }))}
        />
      </FilterSection>

      <FilterSection
        title={t("find.availabilityAndRating")}
        defaultOpen
        activeCount={availabilitySelected.length}
        clearLabel={clearLabel}
        onClear={() => update({ availableToday: null, minRating: null, acceptsAbroad: null })}
      >
        <FilterChecklist
          label={t("find.availabilityAndRating")}
          selected={availabilitySelected}
          onToggle={toggleAvailability}
          options={[
            { value: "availableToday", label: t("find.availableToday") },
            { value: "minRating", label: t("find.minRating") },
            { value: "acceptsAbroad", label: t("find.acceptsAbroad") },
          ]}
        />
      </FilterSection>

      <FilterSection
        title={t("find.language")}
        defaultOpen={selectedLanguages.length > 0}
        activeCount={selectedLanguages.length}
        clearLabel={clearLabel}
        onClear={() => update({ language: null })}
      >
        <FilterChecklist
          label={t("find.language")}
          selected={selectedLanguages}
          onToggle={(v) => toggleList("language", v)}
          options={LANGUAGE_CODES.map((v) => ({ value: v, label: t(`languages.${v}`) }))}
        />
      </FilterSection>

      <FilterSection
        title={t("find.specialization")}
        defaultOpen={selectedSpecs.length > 0}
        activeCount={selectedSpecs.length}
        clearLabel={clearLabel}
        onClear={() => update({ specialization: null })}
      >
        {specsLoading ? (
          <div className="space-y-2 py-1">
            <Skeleton className="h-8 w-full bg-white/15" />
            <Skeleton className="h-8 w-4/5 bg-white/15" />
            <Skeleton className="h-8 w-3/4 bg-white/15" />
          </div>
        ) : (
          <FilterChecklist
            label={t("find.specialization")}
            selected={selectedSpecs}
            onToggle={(v) => toggleList("specialization", v)}
            options={(specs ?? []).map((s) => ({ value: s.slug, label: s.name }))}
            searchable
            searchPlaceholder={t("find.filterOptions")}
            emptyLabel={t("find.noMatches")}
            maxHeightClassName="max-h-56 overflow-y-auto pr-0.5"
          />
        )}
      </FilterSection>

      <FilterSection
        title={t("find.fee")}
        defaultOpen={feeActiveCount > 0}
        activeCount={feeActiveCount}
        clearLabel={clearLabel}
        onClear={() => {
          if (feeDebounceRef.current) window.clearTimeout(feeDebounceRef.current);
          setMinDraft("");
          setMaxDraft("");
          update({ minFee: null, maxFee: null });
        }}
      >
        <div className="space-y-3 pt-1">
          <FilterSegmentedControl
            label={t("find.currency")}
            value={currency}
            onChange={(v) => {
              setCurrencyPref(v);
              setMinDraft("");
              setMaxDraft("");
              update({ currency: v, minFee: null, maxFee: null });
            }}
            options={[
              { value: "ETB" as const, label: "ETB" },
              { value: "USD" as const, label: "USD" },
            ]}
          />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="filter-min-fee" className="mb-1 block text-xs font-medium text-white/85">
                {t("find.minFee")}
              </label>
              <Input
                id="filter-min-fee"
                type="number"
                inputMode="numeric"
                min={0}
                placeholder="0"
                value={minDraft}
                onChange={(e) => {
                  const v = e.target.value;
                  setMinDraft(v);
                  scheduleFeeUpdate("minFee", v);
                }}
                onBlur={(e) => commitFeeNow("minFee", e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitFeeNow("minFee", minDraft);
                }}
                className="border-white/25 bg-white/10 text-sm text-white placeholder:text-white/55 focus:border-white/60 focus:ring-white/25"
              />
            </div>
            <div>
              <label htmlFor="filter-max-fee" className="mb-1 block text-xs font-medium text-white/85">
                {t("find.maxFee")}
              </label>
              <Input
                id="filter-max-fee"
                type="number"
                inputMode="numeric"
                min={0}
                placeholder="∞"
                value={maxDraft}
                onChange={(e) => {
                  const v = e.target.value;
                  setMaxDraft(v);
                  scheduleFeeUpdate("maxFee", v);
                }}
                onBlur={(e) => commitFeeNow("maxFee", e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitFeeNow("maxFee", maxDraft);
                }}
                className="border-white/25 bg-white/10 text-sm text-white placeholder:text-white/55 focus:border-white/60 focus:ring-white/25"
              />
            </div>
          </div>
        </div>
      </FilterSection>

      <FilterSection
        title={t("find.city")}
        defaultOpen={!!selectedCity}
        activeCount={selectedCity ? 1 : 0}
        clearLabel={clearLabel}
        onClear={() => update({ city: null })}
      >
        <FilterChecklist
          label={t("find.city")}
          multiple={false}
          selected={selectedCity ? [selectedCity] : []}
          onToggle={(v) => update({ city: selectedCity === v ? null : v })}
          options={CITIES.map((c) => ({ value: c, label: c }))}
          searchable
          searchPlaceholder={t("find.filterOptions")}
          emptyLabel={t("find.noMatches")}
          maxHeightClassName="max-h-52 overflow-y-auto pr-0.5"
        />
      </FilterSection>

      <FilterSection
        title={t("find.gender")}
        defaultOpen={!!selectedGender}
        activeCount={selectedGender ? 1 : 0}
        clearLabel={clearLabel}
        onClear={() => update({ gender: null })}
      >
        <FilterChecklist
          label={t("find.gender")}
          multiple={false}
          selected={selectedGender ? [selectedGender] : []}
          onToggle={(v) => update({ gender: selectedGender === v ? null : v })}
          options={GENDERS.map((g) => ({ value: g, label: t(`genders.${g}`) }))}
        />
      </FilterSection>
    </FilterSidebar>
  );
}
