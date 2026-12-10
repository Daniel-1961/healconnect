// Prompt 5: Find professionals. Filters as chips in a drawer on mobile, sidebar on desktop. State lives in the URL.
import {
  CITIES,
  type Paginated,
  PROFESSIONAL_TYPES,
  type ProfessionalCardDto,
  SESSION_TYPES,
  LANGUAGE_CODES,
} from "@healconnect/shared";
import {
  Alert,
  Button,
  Drawer,
  EmptyState,
  ErrorState,
  Field,
  FilterChips,
  Input,
  ProfessionalCard,
  ProfessionalCardSkeleton,
  SearchBar,
  Select,
  Switch,
} from "@healconnect/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { HeartHandshake, SearchX, SlidersHorizontal } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useSeo } from "../../lib/seo";
import { setCurrencyPref, useCurrency, useProCardProps } from "./useProCard";

const LIST_KEYS = ["type", "sessionType", "language", "specialization"] as const;
const PAGE_SIZE = 12;

export default function FindPage() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [drawer, setDrawer] = React.useState(false);
  const [q, setQ] = React.useState(params.get("q") ?? "");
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

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };
  const toggleList = (key: (typeof LIST_KEYS)[number], value: string) => {
    const cur = (params.get(key) ?? "").split(",").filter(Boolean);
    const nextVals = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value];
    update({ [key]: nextVals.join(",") || null });
  };
  // The sponsor programme is not a filter people set here: "Clear all" keeps it, and the banner removes it
  const KEEP = ["q", "sort", "currency", "program"];
  const program = params.get("program");
  const activeCount = [...params.keys()].filter((k) => !KEEP.includes(k)).length;
  // One "Clear all" for both buttons: removes the filters, keeps the search text, sort and currency (WEB-24)
  const clearFilters = () => {
    const next = new URLSearchParams();
    for (const k of KEEP) if (params.get(k)) next.set(k, params.get(k)!);
    setParams(next, { replace: true });
  };

  const filters = <Filters params={params} update={update} toggleList={toggleList} currency={currency} />;

  return (
    <div className="hc-container py-6 sm:py-10">
      <h1 className="text-2xl font-bold text-navy sm:text-3xl">{t("find.title")}</h1>
      <div className="mt-4">
        <SearchBar
          value={q}
          onChange={setQ}
          onSubmit={() => update({ q: q.trim() || null })}
          placeholder={t("home.searchPlaceholder")}
          placeholderShort={t("home.searchPlaceholderShort")}
          label={t("home.searchLabel")}
          buttonLabel={t("common.search")}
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

      <div className="mt-6 grid gap-8 lg:grid-cols-[280px_1fr]">
        <aside className="hidden lg:block" aria-label={t("find.filters")}>
          <div className="sticky top-24 space-y-6">{filters}</div>
        </aside>

        <section aria-live="polite" aria-busy={list.isLoading}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="font-medium text-ink">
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

          {list.isLoading && (
            <div className="grid gap-4 md:grid-cols-2">
              {Array.from({ length: 4 }, (_, i) => (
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
          <ul className="grid gap-4 md:grid-cols-2">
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
            <Button variant="secondary" onClick={clearFilters}>
              {t("find.clearFilters")}
            </Button>
            <Button className="flex-1" onClick={() => setDrawer(false)}>
              {t("find.showResults")} ({total})
            </Button>
          </div>
        }
      >
        <div className="space-y-6">{filters}</div>
      </Drawer>
    </div>
  );
}

function Filters({
  params,
  update,
  toggleList,
  currency,
}: {
  params: URLSearchParams;
  update: (p: Record<string, string | null>) => void;
  toggleList: (key: (typeof LIST_KEYS)[number], v: string) => void;
  currency: "ETB" | "USD";
}) {
  const { t, i18n } = useTranslation();
  const list = (k: string) => (params.get(k) ?? "").split(",").filter(Boolean);
  const specs = useQuery({
    // The language is in the key, so names switch when the language does (WEB-24)
    queryKey: ["specializations", i18n.language],
    queryFn: () => api.get<{ slug: string; name: string }[]>("/specializations"),
    staleTime: 300_000,
  });
  const group = (title: string, children: React.ReactNode) => (
    <fieldset>
      <legend className="hc-label mb-2">{title}</legend>
      {children}
    </fieldset>
  );
  return (
    <>
      {group(
        t("find.type"),
        <FilterChips
          label={t("find.type")}
          selected={list("type")}
          onToggle={(v) => toggleList("type", v)}
          options={PROFESSIONAL_TYPES.map((v) => ({ value: v, label: t(`types.${v}`) }))}
        />,
      )}
      {group(
        t("find.sessionType"),
        <FilterChips
          label={t("find.sessionType")}
          selected={list("sessionType")}
          onToggle={(v) => toggleList("sessionType", v)}
          options={SESSION_TYPES.map((v) => ({ value: v, label: t(`sessionTypes.${v}`) }))}
        />,
      )}
      {group(
        t("find.language"),
        <FilterChips
          label={t("find.language")}
          selected={list("language")}
          onToggle={(v) => toggleList("language", v)}
          options={LANGUAGE_CODES.map((v) => ({ value: v, label: t(`languages.${v}`) }))}
        />,
      )}
      {specs.data &&
        group(
          t("find.specialization"),
          <FilterChips
            label={t("find.specialization")}
            selected={list("specialization")}
            onToggle={(v) => toggleList("specialization", v)}
            options={specs.data.map((s) => ({ value: s.slug, label: s.name }))}
          />,
        )}
      <Field label={t("find.city")}>
        <Select value={params.get("city") ?? ""} onChange={(e) => update({ city: e.target.value || null })}>
          <option value="">{t("find.anyCity")}</option>
          {CITIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Select>
      </Field>
      <Field label={t("find.gender")}>
        <Select
          value={params.get("gender") ?? ""}
          onChange={(e) => update({ gender: e.target.value || null })}
        >
          <option value="">{t("find.anyGender")}</option>
          <option value="FEMALE">{t("genders.FEMALE")}</option>
          <option value="MALE">{t("genders.MALE")}</option>
        </Select>
      </Field>
      {group(
        t("find.fee"),
        <div className="space-y-3">
          <FilterChips
            multiple={false}
            label={t("find.currency")}
            selected={[currency]}
            onToggle={(v) => {
              setCurrencyPref(v);
              update({ currency: v, minFee: null, maxFee: null });
            }}
            options={[
              { value: "ETB" as const, label: "ETB" },
              { value: "USD" as const, label: "USD" },
            ]}
          />
          <div className="grid grid-cols-2 gap-2">
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              aria-label={t("find.minFee")}
              placeholder={t("find.minFee")}
              defaultValue={params.get("minFee") ?? ""}
              onBlur={(e) => update({ minFee: e.target.value || null })}
            />
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              aria-label={t("find.maxFee")}
              placeholder={t("find.maxFee")}
              defaultValue={params.get("maxFee") ?? ""}
              onBlur={(e) => update({ maxFee: e.target.value || null })}
            />
          </div>
        </div>,
      )}
      <div className="space-y-1">
        <Switch
          checked={params.get("availableToday") === "true"}
          onCheckedChange={(v) => update({ availableToday: v ? "true" : null })}
          label={t("find.availableToday")}
        />
        <Switch
          checked={params.get("minRating") === "4"}
          onCheckedChange={(v) => update({ minRating: v ? "4" : null })}
          label={t("find.minRating")}
        />
        <Switch
          checked={params.get("acceptsAbroad") === "true"}
          onCheckedChange={(v) => update({ acceptsAbroad: v ? "true" : null })}
          label={t("find.acceptsAbroad")}
        />
      </div>
    </>
  );
}
