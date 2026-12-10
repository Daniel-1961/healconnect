// HealConnect-specific components: Stepper, SearchBar, FilterChips, LanguageSwitcher, ThemeSwitcher, CrisisButton,
// TimeSlotPicker, ProfessionalCard. All text comes in through props (apps translate with i18next).
import {
  BadgeCheck,
  CalendarCheck,
  Check,
  ChevronDown,
  Globe,
  LifeBuoy,
  Monitor,
  Moon,
  Search,
  Sun,
  Star,
  Video,
  Phone,
  MessageCircle,
  Mic,
  Building2,
} from "lucide-react";
import * as React from "react";
import { cn } from "../lib/cn";
import { useTheme, type ThemePreference } from "../lib/theme";
import { Button } from "./button";
import { Avatar, PriceTag } from "./display";

function useMediaQuery(query: string) {
  const get = () => typeof window !== "undefined" && !!window.matchMedia?.(query).matches;
  const [matches, setMatches] = React.useState(get);
  React.useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return matches;
}

// ---------- Stepper ----------
export function Stepper({
  steps,
  current,
  label,
  canSelect,
  onSelect,
}: {
  steps: string[];
  current: number;
  label: string;
  /** Steps that can be opened directly, for example the ones already saved */
  canSelect?: (index: number) => boolean;
  onSelect?: (index: number) => void;
}) {
  return (
    <nav aria-label={label} className="w-full">
      {/* Compact progress bar on phones */}
      <div className="sm:hidden">
        <div className="mb-1.5 flex justify-between text-sm">
          <span className="font-medium text-navy">{steps[current]}</span>
          <span className="text-ink-muted">
            {current + 1} / {steps.length}
          </span>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-line"
          role="progressbar"
          aria-label={label}
          aria-valuetext={`${current + 1} / ${steps.length}: ${steps[current]}`}
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={current + 1}
        >
          <div
            className="h-full rounded-full bg-teal transition-all"
            style={{ width: `${((current + 1) / steps.length) * 100}%` }}
          />
        </div>
      </div>
      <ol className="hidden items-center gap-2 sm:flex">
        {steps.map((s, i) => (
          <li
            key={s}
            className="flex flex-1 items-center gap-2"
            aria-current={i === current ? "step" : undefined}
          >
            {(() => {
              const body = (
                <>
                  <span
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                      i < current
                        ? "bg-teal text-on-teal"
                        : i === current
                          ? "border-2 border-teal text-teal"
                          : "border-2 border-line text-ink-muted",
                    )}
                  >
                    {i < current ? <Check className="h-4 w-4" aria-hidden /> : i + 1}
                  </span>
                  <span
                    className={cn(
                      "truncate text-sm",
                      i === current ? "font-semibold text-navy" : "text-ink-muted",
                    )}
                  >
                    {s}
                  </span>
                </>
              );
              return onSelect && i !== current && canSelect?.(i) ? (
                <button
                  type="button"
                  onClick={() => onSelect(i)}
                  className="flex min-h-touch min-w-0 items-center gap-2 rounded-control hover:underline"
                >
                  {body}
                </button>
              ) : (
                <span className="flex min-w-0 items-center gap-2">{body}</span>
              );
            })()}
            {i < steps.length - 1 && <span className="h-px flex-1 bg-line" aria-hidden />}
          </li>
        ))}
      </ol>
    </nav>
  );
}

// ---------- SearchBar ----------
export function SearchBar({
  value,
  onChange,
  onSubmit,
  placeholder,
  placeholderShort,
  buttonLabel,
  label,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit?: () => void;
  placeholder: string;
  /** Shown on narrow screens, where the full hint is cut off (DES-09) */
  placeholderShort?: string;
  buttonLabel?: string;
  label: string;
  className?: string;
}) {
  const narrow = useMediaQuery("(max-width: 479px)");
  return (
    <form
      role="search"
      className={cn(
        "flex w-full items-center gap-2 rounded-card border border-line-strong bg-surface p-1.5 shadow-soft focus-within:border-teal",
        className,
      )}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.();
      }}
    >
      <Search className="ml-2 h-5 w-5 shrink-0 text-ink-muted" aria-hidden />
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={narrow && placeholderShort ? placeholderShort : placeholder}
        className="min-h-touch w-full min-w-0 bg-transparent px-1 text-base text-ink placeholder:text-ink-muted focus:outline-none"
      />
      {buttonLabel && (
        <Button type="submit" className="shrink-0">
          {buttonLabel}
        </Button>
      )}
    </form>
  );
}

// ---------- FilterChips ----------
export function FilterChips<T extends string>({
  options,
  selected,
  onToggle,
  label,
  multiple = true,
}: {
  options: { value: T; label: string }[];
  selected: T[];
  onToggle: (v: T) => void;
  label: string;
  multiple?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const active = selected.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            role={multiple ? "checkbox" : "radio"}
            aria-checked={active}
            onClick={() => onToggle(o.value)}
            className={cn(
              "inline-flex min-h-touch items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors",
              active
                ? "border-teal bg-teal text-on-teal"
                : "border-line-strong bg-surface text-ink hover:border-teal",
            )}
          >
            {active && <Check className="h-4 w-4" aria-hidden />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// ---------- LanguageSwitcher ----------
export function LanguageSwitcher({
  value,
  onChange,
  label,
  options = [
    { code: "am", label: "አማርኛ" },
    { code: "om", label: "Afaan Oromoo" },
    { code: "en", label: "English" },
  ],
  compact,
}: {
  value: string;
  onChange: (code: string) => void;
  label: string;
  options?: { code: string; label: string }[];
  compact?: boolean;
}) {
  return (
    <label className="relative inline-flex items-center">
      <span className="sr-only">{label}</span>
      <Globe className="pointer-events-none absolute left-2.5 h-4 w-4 text-ink-muted" aria-hidden />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "min-h-touch appearance-none rounded-control border border-line-strong bg-surface pl-8 pr-8 text-sm font-medium text-ink hover:border-teal focus:border-teal",
          compact && "w-[8.5rem]",
        )}
      >
        {options.map((o) => (
          <option key={o.code} value={o.code} lang={o.code}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-ink-muted" aria-hidden />
    </label>
  );
}

// ---------- ThemeSwitcher ----------
/** Light, dark or follow the device, as three buttons. Saved on this device. */
export function ThemeSwitcher({
  label,
  labels,
  className,
}: {
  label: string;
  labels: Record<ThemePreference, string>;
  className?: string;
}) {
  const { preference, setPreference } = useTheme();
  const options: { value: ThemePreference; icon: typeof Sun }[] = [
    { value: "light", icon: Sun },
    { value: "dark", icon: Moon },
    { value: "system", icon: Monitor },
  ];
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("inline-flex gap-1 rounded-card bg-teal-soft p-1", className)}
    >
      {options.map(({ value, icon: Icon }) => {
        const active = preference === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            onClick={() => setPreference(value)}
            className={cn(
              "inline-flex min-h-touch items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors",
              active ? "bg-surface text-navy shadow-soft" : "text-ink-muted hover:text-ink",
            )}
          >
            <Icon className="h-4 w-4" aria-hidden />
            {labels[value]}
          </button>
        );
      })}
    </div>
  );
}

// ---------- CrisisButton (FR-25) ----------
const CRISIS_SEEN_KEY = "hc-crisis-label-seen";

/**
 * Red help button. Floating on phones it is a round icon button so it covers less of the page (DES-09);
 * the label shows on the first visit for a few seconds, and always from 640 px up. The accessible name is
 * always the full label.
 */
export function CrisisButton({
  label,
  onClick,
  floating = true,
}: {
  label: string;
  onClick: () => void;
  floating?: boolean;
}) {
  const [introduce, setIntroduce] = React.useState(false);
  React.useEffect(() => {
    if (!floating) return;
    try {
      if (localStorage.getItem(CRISIS_SEEN_KEY)) return;
      localStorage.setItem(CRISIS_SEEN_KEY, "1");
    } catch {
      return;
    }
    setIntroduce(true);
    const id = window.setTimeout(() => setIntroduce(false), 8000);
    return () => window.clearTimeout(id);
  }, [floating]);
  const compact = floating && !introduce;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "inline-flex min-h-touch items-center justify-center gap-2 rounded-full bg-danger text-sm font-semibold text-on-danger shadow-lift hover:bg-danger/90",
        compact ? "h-14 w-14 sm:h-auto sm:w-auto sm:px-4" : "px-4",
        floating &&
          "fixed bottom-[calc(1rem+var(--hc-bottom-bar,0px))] right-4 z-40 sm:bottom-[calc(1.5rem+var(--hc-bottom-bar,0px))] sm:right-6",
      )}
    >
      <LifeBuoy className={cn(compact ? "h-6 w-6 sm:h-4 sm:w-4" : "h-4 w-4")} aria-hidden />
      <span className={cn(compact && "sr-only sm:not-sr-only")} aria-hidden>
        {label}
      </span>
    </button>
  );
}

// ---------- TimeSlotPicker ----------
export interface SlotDay {
  date: string; // YYYY-MM-DD
  weekdayLabel: string; // "Mon"
  dayLabel: string; // "Dec 8"
  ethiopianLabel: string; // "ኅዳር 29"
  /** label: the time as the reader uses it; secondaryLabel: optional second clock (Ethiopian time) */
  slots: { startsAt: string; label: string; secondaryLabel?: string }[];
}

export function TimeSlotPicker({
  days,
  selectedDate,
  onSelectDate,
  selectedSlot,
  onSelectSlot,
  emptyLabel,
  label,
  slotsLabel,
}: {
  days: SlotDay[];
  selectedDate: string | null;
  onSelectDate: (d: string) => void;
  selectedSlot: string | null;
  onSelectSlot: (startsAt: string) => void;
  emptyLabel: string;
  /** Name of the row of days */
  label: string;
  /** Name of the grid of times */
  slotsLabel: string;
}) {
  const day = days.find((d) => d.date === selectedDate) ?? days[0];
  return (
    <div>
      <div role="group" aria-label={label} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
        {days.map((d) => {
          const active = d.date === day?.date;
          return (
            <button
              key={d.date}
              type="button"
              aria-pressed={active}
              disabled={d.slots.length === 0}
              onClick={() => onSelectDate(d.date)}
              className={cn(
                "flex min-w-[76px] shrink-0 flex-col items-center rounded-card border px-2 py-2 transition-colors disabled:opacity-disabled",
                active
                  ? "border-teal bg-teal text-on-teal"
                  : "border-line-strong bg-surface hover:border-teal",
              )}
            >
              <span className={cn("text-xs font-medium", active ? "text-on-teal" : "text-ink-muted")}>
                {d.weekdayLabel}
              </span>
              <span className="text-base font-semibold">{d.dayLabel}</span>
              <span className={cn("text-xs", active ? "text-on-teal" : "text-ink-muted")} lang="am">
                {d.ethiopianLabel}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-3">
        {!day || day.slots.length === 0 ? (
          <p className="rounded-card bg-page px-4 py-6 text-center text-ink-muted">{emptyLabel}</p>
        ) : (
          <div role="group" aria-label={slotsLabel} className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {day.slots.map((s) => {
              const active = s.startsAt === selectedSlot;
              return (
                <button
                  key={s.startsAt}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectSlot(s.startsAt)}
                  className={cn(
                    "flex min-h-touch flex-col items-center justify-center rounded-control border px-1 py-1 text-sm font-semibold transition-colors",
                    active
                      ? "border-teal bg-teal text-on-teal"
                      : "border-line-strong bg-surface text-navy hover:border-teal",
                  )}
                >
                  <span className="whitespace-nowrap">{s.label}</span>
                  {s.secondaryLabel && (
                    <span
                      className={cn(
                        "whitespace-nowrap text-xs font-normal",
                        active ? "text-on-teal" : "text-ink-muted",
                      )}
                    >
                      {s.secondaryLabel}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- ProfessionalCard ----------
export const sessionTypeIcons = {
  VIDEO: Video,
  VOICE: Mic,
  CHAT: MessageCircle,
  PHONE: Phone,
  IN_PERSON: Building2,
} as const;

export interface ProfessionalCardProps {
  href: string;
  name: string;
  title?: string | null;
  typeLabel: string;
  canPrescribe: boolean;
  prescribeLabel: string;
  photoUrl?: string | null;
  verifiedLabel: string;
  specializations: string[];
  rating: number;
  reviewCount: number;
  ratingLabel: string;
  reviewCountLabel: string;
  price: number | null;
  currency: "ETB" | "USD";
  fromLabel: string;
  nextAvailableLabel?: string | null;
  /** Screen-reader name of the specializations list */
  specializationsLabel: string;
  /** A short highlighted line, for example "Covered by your sponsorship" */
  note?: string;
  linkComponent?: React.ElementType;
}

/**
 * Search result card: only what helps choose (who, rating, main focus, price, next free time).
 * City, languages and session types are on the profile page.
 */
export function ProfessionalCard(p: ProfessionalCardProps) {
  const Link = p.linkComponent ?? "a";
  const linkProps = p.linkComponent ? { to: p.href } : { href: p.href };
  const fullName = [p.title, p.name].filter(Boolean).join(" ");
  const shown = p.specializations.slice(0, 2);
  const more = p.specializations.length - shown.length;
  return (
    <article className="hc-card group relative flex h-full flex-col p-4 transition hover:border-teal/40 hover:shadow-lift sm:p-5">
      <div className="flex items-start gap-3.5">
        <Avatar name={p.name} src={p.photoUrl} size={56} />
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-1.5 text-base font-semibold leading-snug text-navy sm:text-lg">
            <Link
              {...linkProps}
              className="truncate after:absolute after:inset-0 after:rounded-card focus:outline-none"
            >
              {fullName}
            </Link>
            <BadgeCheck
              className="h-[18px] w-[18px] shrink-0 text-teal"
              aria-label={p.verifiedLabel}
              role="img"
            >
              <title>{p.verifiedLabel}</title>
            </BadgeCheck>
          </h3>
          <p className="truncate text-sm text-ink-muted">
            {p.typeLabel}
            {p.canPrescribe && <span className="font-medium text-teal-dark"> · {p.prescribeLabel}</span>}
          </p>
          {p.reviewCount > 0 && (
            <p className="mt-1 flex items-center gap-1 text-sm">
              <Star className="h-4 w-4 fill-rating text-rating" aria-hidden />
              <span className="font-semibold text-ink">{p.rating.toFixed(1)}</span>
              <span className="text-ink-muted" aria-hidden>
                ({p.reviewCount})
              </span>
              <span className="sr-only">
                {p.ratingLabel} {p.reviewCountLabel}
              </span>
            </p>
          )}
        </div>
      </div>
      {shown.length > 0 && (
        // One row on every card: long names are shortened, "+N" always stays visible
        <ul className="mt-3 flex gap-1.5" aria-label={p.specializationsLabel}>
          {shown.map((s) => (
            <li
              key={s}
              title={s}
              className="min-w-0 truncate rounded-full bg-page px-2.5 py-1 text-xs font-medium text-ink-muted"
            >
              {s}
            </li>
          ))}
          {more > 0 && (
            <li className="shrink-0 rounded-full bg-page px-2.5 py-1 text-xs font-medium text-ink-muted">
              +{more}
            </li>
          )}
        </ul>
      )}
      {p.note && (
        <p className="mt-3 inline-flex items-center gap-1.5 self-start rounded-full bg-teal-soft px-2.5 py-1 text-xs font-semibold text-teal-dark">
          <BadgeCheck className="h-3.5 w-3.5" aria-hidden />
          {p.note}
        </p>
      )}
      {/* Pushed to the bottom so prices line up across a row of cards */}
      <div className="mt-auto pt-4">
        <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
          <PriceTag amount={p.price} currency={p.currency} prefix={p.fromLabel} />
          {p.nextAvailableLabel && (
            <span className="inline-flex min-w-0 items-center gap-1 text-right text-sm font-medium text-success">
              <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0">{p.nextAvailableLabel}</span>
            </span>
          )}
        </div>
      </div>
    </article>
  );
}

export function ProfessionalCardSkeleton() {
  return (
    <div className="hc-card flex h-full flex-col p-4 sm:p-5" aria-hidden>
      <div className="flex gap-3.5">
        <div className="hc-skeleton h-14 w-14 rounded-full" />
        <div className="flex-1 space-y-2">
          <div className="hc-skeleton h-5 w-2/3" />
          <div className="hc-skeleton h-4 w-1/2" />
          <div className="hc-skeleton h-4 w-1/4" />
        </div>
      </div>
      <div className="mt-3 flex gap-1.5">
        <div className="hc-skeleton h-6 w-20 rounded-full" />
        <div className="hc-skeleton h-6 w-24 rounded-full" />
      </div>
      <div className="mt-4 flex justify-between border-t border-line pt-3">
        <div className="hc-skeleton h-5 w-1/3" />
        <div className="hc-skeleton h-5 w-1/3" />
      </div>
    </div>
  );
}
