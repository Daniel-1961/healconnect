// Collapsible sidebar filter primitives: FilterSidebar, FilterSection, FilterChecklist, FilterSegmentedControl.
import { Check, ChevronDown, ChevronUp, Search, SlidersHorizontal, X } from "lucide-react";
import * as React from "react";
import { cn } from "../lib/cn";

/**
 * Clean, structured filter sidebar container.
 * Pass `embedded` when rendering inside a mobile Drawer that already supplies the outer chrome.
 */
export function FilterSidebar({
  title,
  activeCount = 0,
  clearAllLabel,
  onClearAll,
  embedded = false,
  className,
  children,
}: {
  title: string;
  activeCount?: number;
  clearAllLabel?: string;
  onClearAll?: () => void;
  embedded?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  if (embedded) {
    return <div className={cn("-mx-5 -my-4 divide-y divide-line", className)}>{children}</div>;
  }

  return (
    <div className={cn("overflow-hidden rounded-card border border-line bg-surface", className)}>
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-sm font-semibold text-navy">{title}</h2>
          {activeCount > 0 && (
            <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-teal-soft px-1.5 text-xs font-semibold text-teal-dark">
              {activeCount}
            </span>
          )}
        </div>
        {activeCount > 0 && onClearAll && clearAllLabel ? (
          <button
            type="button"
            onClick={onClearAll}
            className="relative inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-page px-2.5 py-1 text-xs font-medium text-ink-muted transition-colors hover:border-line-strong hover:text-ink before:absolute before:-inset-x-1 before:-inset-y-1.5 before:content-['']"
          >
            {clearAllLabel}
          </button>
        ) : (
          <SlidersHorizontal className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
        )}
      </div>
      <div className="divide-y divide-line">{children}</div>
    </div>
  );
}

/** Collapsible filter accordion section with an inline Clear pill when selections are active. */
export function FilterSection({
  title,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  activeCount = 0,
  clearLabel,
  onClear,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  activeCount?: number;
  clearLabel?: string;
  onClear?: () => void;
  children: React.ReactNode;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (!isControlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const panelId = React.useId();
  const hasActive = activeCount > 0;
  const Chevron = isOpen ? ChevronUp : ChevronDown;

  return (
    <div>
      <div className="flex items-center gap-1.5 px-4 py-1">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={panelId}
          onClick={() => setOpen(!isOpen)}
          className="flex min-h-touch min-w-0 flex-1 items-center justify-between gap-2 text-left text-sm font-medium text-navy transition-colors hover:text-teal"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">{title}</span>
            {!isOpen && hasActive && (
              <span className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-teal-soft px-1.5 text-xs font-semibold text-teal-dark">
                {activeCount}
              </span>
            )}
          </span>
          {!(hasActive && onClear && clearLabel) && (
            <Chevron className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
          )}
        </button>
        {hasActive && onClear && clearLabel && (
          <>
            <button
              type="button"
              onClick={onClear}
              aria-label={`${clearLabel} ${title}`}
              className="relative inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-medium text-ink-muted transition-colors hover:border-line-strong hover:bg-page hover:text-ink before:absolute before:-inset-x-1 before:-inset-y-2 before:content-['']"
            >
              <span>{clearLabel}</span>
              <X className="h-3 w-3" aria-hidden />
            </button>
            <button
              type="button"
              aria-label={title}
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => setOpen(!isOpen)}
              className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-page hover:text-ink before:absolute before:-inset-1.5 before:content-['']"
            >
              <Chevron className="h-4 w-4" aria-hidden />
            </button>
          </>
        )}
      </div>
      {isOpen && (
        <div id={panelId} className="px-4 pb-3.5 pt-0.5">
          {children}
        </div>
      )}
    </div>
  );
}

/** Vertical checklist for multi-select checkboxes or single-select radio items inside a FilterSection. */
export function FilterChecklist({
  options,
  selected,
  onToggle,
  label,
  multiple = true,
  searchable = false,
  searchPlaceholder,
  emptyLabel,
  maxHeightClassName,
}: {
  options: { value: string; label: string }[];
  selected: string[];
  onToggle: (value: string) => void;
  label: string;
  multiple?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyLabel?: string;
  maxHeightClassName?: string;
}) {
  const [query, setQuery] = React.useState("");
  const showSearch = searchable && options.length > 6;
  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query]);

  return (
    <div className="space-y-1.5">
      {showSearch && (
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder ?? label}
            className="min-h-touch w-full rounded-control border border-line-strong bg-page/50 pl-8 pr-8 text-sm text-ink placeholder:text-ink-muted focus:border-teal focus:bg-surface focus:outline-none focus:ring-2 focus:ring-teal/30"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={searchPlaceholder ?? label}
              className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted hover:bg-page hover:text-ink"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
        </div>
      )}
      <div
        role={multiple ? "group" : "radiogroup"}
        aria-label={label}
        className={cn("space-y-0.5", maxHeightClassName)}
      >
        {filtered.length === 0 ? (
          <p className="py-3 text-center text-xs text-ink-muted">{emptyLabel}</p>
        ) : (
          filtered.map((o) => {
            const active = selected.includes(o.value);
            return (
              <button
                key={o.value}
                type="button"
                role={multiple ? "checkbox" : "radio"}
                aria-checked={active}
                onClick={() => onToggle(o.value)}
                className="flex min-h-touch w-full items-center gap-2.5 rounded-control px-2 text-left text-sm transition-colors hover:bg-page"
              >
                <span
                  aria-hidden
                  className={cn(
                    "flex h-[18px] w-[18px] shrink-0 items-center justify-center border-[1.5px] transition-colors",
                    multiple ? "rounded-[5px]" : "rounded-full",
                    active ? "border-teal bg-teal text-on-teal" : "border-line-strong bg-surface",
                  )}
                >
                  {active &&
                    (multiple ? (
                      <Check className="h-3 w-3" strokeWidth={3} />
                    ) : (
                      <span className="h-2 w-2 rounded-full bg-on-teal" />
                    ))}
                </span>
                <span
                  className={cn("min-w-0 flex-1 leading-snug", active ? "font-medium text-navy" : "text-ink")}
                >
                  {o.label}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

/** Compact segmented radio bar (e.g. currency toggle) inside a FilterSection. */
export function FilterSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("grid gap-0.5 rounded-control border border-line bg-page p-0.5", className)}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "relative min-h-[38px] rounded-[8px] px-2 text-xs transition-colors before:absolute before:-inset-y-1 before:inset-x-0 before:content-['']",
              active
                ? "bg-surface font-semibold text-navy shadow-soft"
                : "font-medium text-ink-muted hover:text-ink",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
