// HealConnect-specific components: Stepper, SearchBar, FilterChips, LanguageSwitcher, CrisisButton,
// TimeSlotPicker, ProfessionalCard. All text comes in through props (apps translate with i18next).
import {
  Check,
  Globe,
  LifeBuoy,
  MapPin,
  Search,
  Video,
  Phone,
  MessageCircle,
  Mic,
  Building2,
} from "lucide-react";
import * as React from "react";
import { cn } from "../lib/cn";
import { Avatar, Badge, PriceTag, Rating, VerifiedBadge } from "./display";

// ---------- Stepper ----------
export function Stepper({ steps, current, label }: { steps: string[]; current: number; label: string }) {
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
            <span
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                i < current
                  ? "bg-teal text-white"
                  : i === current
                    ? "border-2 border-teal text-teal"
                    : "border-2 border-line text-ink-muted",
              )}
            >
              {i < current ? <Check className="h-4 w-4" aria-hidden /> : i + 1}
            </span>
            <span
              className={cn("truncate text-sm", i === current ? "font-semibold text-navy" : "text-ink-muted")}
            >
              {s}
            </span>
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
  buttonLabel,
  label,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit?: () => void;
  placeholder: string;
  buttonLabel?: string;
  label: string;
  className?: string;
}) {
  return (
    <form
      role="search"
      className={cn(
        "flex w-full items-center gap-2 rounded-[14px] border border-line bg-surface p-1.5 shadow-soft focus-within:border-teal",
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
        placeholder={placeholder}
        className="min-h-touch w-full min-w-0 bg-transparent px-1 text-base text-ink placeholder:text-ink-muted/80 focus:outline-none"
      />
      {buttonLabel && (
        <button
          type="submit"
          className="min-h-touch shrink-0 rounded-[10px] bg-teal px-5 font-semibold text-white hover:bg-teal-dark"
        >
          {buttonLabel}
        </button>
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
              "inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors",
              active
                ? "border-teal bg-teal text-white"
                : "border-line bg-surface text-ink hover:border-teal/60",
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
          "min-h-touch appearance-none rounded-[10px] border border-line bg-surface pl-8 pr-3 text-sm font-medium text-ink hover:border-teal/60 focus:border-teal",
          compact && "w-[7.5rem]",
        )}
      >
        {options.map((o) => (
          <option key={o.code} value={o.code} lang={o.code}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// ---------- CrisisButton (FR-25) ----------
export function CrisisButton({
  label,
  onClick,
  floating = true,
}: {
  label: string;
  onClick: () => void;
  floating?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex min-h-touch items-center gap-2 rounded-full bg-danger px-4 text-sm font-semibold text-white shadow-lift hover:bg-danger/90",
        floating && "fixed bottom-4 right-4 z-40 sm:bottom-6 sm:right-6",
      )}
    >
      <LifeBuoy className="h-4 w-4" aria-hidden />
      {label}
    </button>
  );
}

// ---------- TimeSlotPicker ----------
export interface SlotDay {
  date: string; // YYYY-MM-DD
  weekdayLabel: string; // "Mon"
  dayLabel: string; // "Dec 8"
  ethiopianLabel: string; // "ኅዳር 29"
  slots: { startsAt: string; label: string }[];
}

export function TimeSlotPicker({
  days,
  selectedDate,
  onSelectDate,
  selectedSlot,
  onSelectSlot,
  emptyLabel,
  label,
}: {
  days: SlotDay[];
  selectedDate: string | null;
  onSelectDate: (d: string) => void;
  selectedSlot: string | null;
  onSelectSlot: (startsAt: string) => void;
  emptyLabel: string;
  label: string;
}) {
  const day = days.find((d) => d.date === selectedDate) ?? days[0];
  return (
    <div>
      <div role="tablist" aria-label={label} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
        {days.map((d) => {
          const active = d.date === day?.date;
          return (
            <button
              key={d.date}
              role="tab"
              type="button"
              aria-selected={active}
              disabled={d.slots.length === 0}
              onClick={() => onSelectDate(d.date)}
              className={cn(
                "flex min-w-[76px] shrink-0 flex-col items-center rounded-card border px-2 py-2 transition-colors disabled:opacity-40",
                active ? "border-teal bg-teal text-white" : "border-line bg-surface hover:border-teal/60",
              )}
            >
              <span className={cn("text-xs font-medium", active ? "text-white/90" : "text-ink-muted")}>
                {d.weekdayLabel}
              </span>
              <span className="text-base font-semibold">{d.dayLabel}</span>
              <span className={cn("text-[11px]", active ? "text-white/85" : "text-ink-muted")} lang="am">
                {d.ethiopianLabel}
              </span>
            </button>
          );
        })}
      </div>
      <div role="tabpanel" className="mt-3">
        {!day || day.slots.length === 0 ? (
          <p className="rounded-card bg-page px-4 py-6 text-center text-ink-muted">{emptyLabel}</p>
        ) : (
          <div role="radiogroup" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {day.slots.map((s) => {
              const active = s.startsAt === selectedSlot;
              return (
                <button
                  key={s.startsAt}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onSelectSlot(s.startsAt)}
                  className={cn(
                    "min-h-touch rounded-[10px] border text-sm font-semibold transition-colors",
                    active
                      ? "border-teal bg-teal text-white"
                      : "border-line bg-surface text-navy hover:border-teal",
                  )}
                >
                  {s.label}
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
  city: string;
  verifiedLabel: string;
  specializations: string[];
  languages: string[];
  sessionTypes: (keyof typeof sessionTypeIcons)[];
  sessionTypeLabels: Record<string, string>;
  rating: number;
  ratingLabel: string;
  reviewCountLabel: string;
  price: number | null;
  currency: "ETB" | "USD";
  fromLabel: string;
  nextAvailableLabel?: string | null;
  linkComponent?: React.ElementType;
}

export function ProfessionalCard(p: ProfessionalCardProps) {
  const Link = p.linkComponent ?? "a";
  const linkProps = p.linkComponent ? { to: p.href } : { href: p.href };
  const fullName = [p.title, p.name].filter(Boolean).join(" ");
  return (
    <article className="hc-card group relative flex flex-col p-4 transition-shadow hover:shadow-lift sm:p-5">
      <div className="flex gap-4">
        <Avatar name={p.name} src={p.photoUrl} size={64} />
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-semibold leading-snug text-navy">
            <Link
              {...linkProps}
              className="after:absolute after:inset-0 after:rounded-card focus:outline-none"
            >
              {fullName}
            </Link>
          </h3>
          <p className="text-sm text-ink-muted">
            {p.typeLabel}
            {p.canPrescribe && <span className="font-medium text-teal-dark"> · {p.prescribeLabel}</span>}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <VerifiedBadge label={p.verifiedLabel} />
            <Rating value={p.rating} label={p.ratingLabel} count={1} countLabel={p.reviewCountLabel} />
          </div>
        </div>
      </div>
      {p.specializations.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="specializations">
          {p.specializations.slice(0, 3).map((s) => (
            <li key={s}>
              <Badge>{s}</Badge>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted">
        <span className="inline-flex items-center gap-1">
          <MapPin className="h-4 w-4" aria-hidden />
          {p.city}
        </span>
        <span className="inline-flex items-center gap-1">
          <Globe className="h-4 w-4" aria-hidden />
          {p.languages.join(", ")}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5" aria-label="session types">
        {p.sessionTypes.map((st) => {
          const Icon = sessionTypeIcons[st];
          return (
            <span
              key={st}
              className="inline-flex items-center gap-1 rounded-md bg-page px-2 py-1 text-xs font-medium text-ink-muted"
            >
              <Icon className="h-3.5 w-3.5" aria-hidden />
              {p.sessionTypeLabels[st]}
            </span>
          );
        })}
      </div>
      <div className="mt-4 flex items-end justify-between gap-2 border-t border-line pt-3">
        <PriceTag amount={p.price} currency={p.currency} prefix={p.fromLabel} />
        {p.nextAvailableLabel && (
          <span className="text-right text-sm font-medium text-success">{p.nextAvailableLabel}</span>
        )}
      </div>
    </article>
  );
}

export function ProfessionalCardSkeleton() {
  return (
    <div className="hc-card p-5" aria-hidden>
      <div className="flex gap-4">
        <div className="hc-skeleton h-16 w-16 rounded-full" />
        <div className="flex-1 space-y-2">
          <div className="hc-skeleton h-5 w-2/3" />
          <div className="hc-skeleton h-4 w-1/2" />
          <div className="hc-skeleton h-4 w-1/3" />
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <div className="hc-skeleton h-6 w-20 rounded-full" />
        <div className="hc-skeleton h-6 w-24 rounded-full" />
      </div>
      <div className="hc-skeleton mt-6 h-5 w-1/3" />
    </div>
  );
}
