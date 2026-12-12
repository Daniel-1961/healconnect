// Display components: Card, Badge, Avatar, Rating, Skeleton, EmptyState, ErrorState, Alert, Spinner, PriceTag,
// PageHeader.
import { AlertCircle, BadgeCheck, Inbox, Loader2, Star, type LucideIcon } from "lucide-react";
import * as React from "react";
import { type StatusFamily, statusKey, statusTone } from "@healconnect/shared";
import { cn } from "../lib/cn";
import { Button } from "./button";

export function Card({
  className,
  as: Tag = "div",
  ...props
}: React.HTMLAttributes<HTMLElement> & { as?: "div" | "section" | "article" | "li" }) {
  return <Tag className={cn("hc-card p-5", className)} {...props} />;
}

const badgeTones = {
  neutral: "bg-page text-ink-muted border-line",
  teal: "bg-teal-soft text-teal-dark border-teal/20",
  success: "bg-success/10 text-success border-success/20",
  warning: "bg-warning/10 text-warning border-warning/20",
  danger: "bg-danger-soft text-danger border-danger/20",
  navy: "bg-inverse text-inverse-fg border-inverse",
} as const;

export function Badge({
  tone = "neutral",
  className,
  children,
  icon: Icon,
}: {
  tone?: keyof typeof badgeTones;
  className?: string;
  children: React.ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-sm font-medium",
        badgeTones[tone],
        className,
      )}
    >
      {Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}
      {children}
    </span>
  );
}

/**
 * A status with its one colour and its translated label (CON-03). Pass the app's `t`; unknown values fall
 * back to the raw value rather than a missing-key string.
 */
export function StatusBadge({
  family,
  status,
  t,
  className,
}: {
  family: StatusFamily;
  status: string;
  t: (key: string, opts?: { defaultValue?: string }) => string;
  className?: string;
}) {
  return (
    <Badge tone={statusTone(family, status)} className={className}>
      {t(statusKey(family, status), { defaultValue: status })}
    </Badge>
  );
}

export function VerifiedBadge({ label, className }: { label: string; className?: string }) {
  return (
    <Badge tone="teal" icon={BadgeCheck} className={className}>
      {label}
    </Badge>
  );
}

export function Avatar({
  name,
  src,
  size = 56,
  shape = "circle",
  className,
}: {
  name: string;
  src?: string | null;
  size?: number;
  shape?: "circle" | "rounded" | "square";
  className?: string;
}) {
  const initials = name
    .replace(/^(Dr\.?\s+)/i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
  const radius = shape === "square" ? "rounded-none" : shape === "rounded" ? "rounded-xl" : "rounded-full";
  // A photo that fails to load (missing file, network) falls back to the initials, not a broken image
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  return src && src !== failedSrc ? (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={cn("shrink-0 object-cover", radius, className)}
      style={{ width: size, height: size }}
      onError={() => setFailedSrc(src)}
    />
  ) : (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center bg-teal-soft font-semibold text-teal-dark",
        radius,
        className,
      )}
      style={{ width: size, height: size, fontSize: size * 0.36 }}
    >
      {initials}
    </span>
  );
}

/** Read-only stars, or an input when onChange is given. */
export function Rating({
  value,
  count,
  onChange,
  size = 16,
  label,
  countLabel,
  starLabel = (n) => String(n),
}: {
  value: number;
  count?: number;
  onChange?: (v: number) => void;
  size?: number;
  label: string; // e.g. "Rating 4.5 out of 5"
  countLabel?: string; // e.g. "(23 reviews)"
  /** Spoken name of each star when rating, e.g. n => t("review.stars", { count: n }) ("3 stars") */
  starLabel?: (n: number) => string;
}) {
  if (onChange) {
    return (
      <div role="radiogroup" aria-label={label} className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={starLabel(n)}
            onClick={() => onChange(n)}
            className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-teal-soft"
          >
            <Star
              className={cn("h-7 w-7", n <= value ? "fill-rating text-rating" : "text-line-strong")}
              aria-hidden
            />
          </button>
        ))}
      </div>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-sm text-ink-muted" aria-label={label} role="img">
      <Star className="fill-rating text-rating" style={{ width: size, height: size }} aria-hidden />
      <span className="font-semibold text-ink" aria-hidden>
        {value > 0 ? value.toFixed(1) : "–"}
      </span>
      {count !== undefined && countLabel && <span aria-hidden>{countLabel}</span>}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("hc-skeleton", className)} aria-hidden />;
}

export function Spinner({ label, className }: { label: string; className?: string }) {
  return (
    <div
      role="status"
      className={cn("flex items-center justify-center gap-2 py-8 text-ink-muted", className)}
    >
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
      <span className="sr-only">{label}</span>
    </div>
  );
}

type HeadingLevel = 1 | 2 | 3;
const headingTag = (level: HeadingLevel) => `h${level}` as "h1" | "h2" | "h3";

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
  headingLevel = 3,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
  /** 1 when the block is the whole page (e.g. "page not found"), 2 under a page title */
  headingLevel?: HeadingLevel;
}) {
  const H = headingTag(headingLevel);
  return (
    <div className={cn("flex flex-col items-center px-6 py-12 text-center", className)}>
      <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-teal-soft">
        <Icon className="h-7 w-7 text-teal" aria-hidden />
      </span>
      <H className="text-lg font-semibold text-navy">{title}</H>
      {description && <p className="mt-1 max-w-sm text-ink-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title,
  description,
  retryLabel,
  onRetry,
  className,
  headingLevel = 3,
  action,
}: {
  title: string;
  description?: string;
  retryLabel?: string;
  onRetry?: () => void;
  className?: string;
  headingLevel?: HeadingLevel;
  /** Extra control beside "Try again", e.g. a link back */
  action?: React.ReactNode;
}) {
  const H = headingTag(headingLevel);
  return (
    <div role="alert" className={cn("flex flex-col items-center px-6 py-12 text-center", className)}>
      <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-danger-soft">
        <AlertCircle className="h-7 w-7 text-danger" aria-hidden />
      </span>
      <H className="text-lg font-semibold text-navy">{title}</H>
      {description && <p className="mt-1 max-w-sm text-ink-muted">{description}</p>}
      {((onRetry && retryLabel) || action) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {onRetry && retryLabel && (
            <Button variant="secondary" onClick={onRetry}>
              {retryLabel}
            </Button>
          )}
          {action}
        </div>
      )}
    </div>
  );
}

const alertTones = {
  info: "border-teal/30 bg-teal-soft text-navy",
  success: "border-success/30 bg-success/10 text-navy",
  warning: "border-warning/30 bg-warning/10 text-navy",
  danger: "border-danger/30 bg-danger-soft text-navy",
} as const;

export function Alert({
  tone = "info",
  title,
  children,
  icon: Icon,
  className,
}: {
  tone?: keyof typeof alertTones;
  title?: React.ReactNode;
  children?: React.ReactNode;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex gap-3 rounded-card border p-4", alertTones[tone], className)}
    >
      {Icon && <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />}
      <div>
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn("text-sm", title && "mt-0.5")}>{children}</div>}
      </div>
    </div>
  );
}

/** Shows a price in ETB or USD (FR-05). */
export function PriceTag({
  amount,
  currency,
  prefix,
  suffix,
  className,
}: {
  amount: number | null | undefined;
  currency: "ETB" | "USD";
  prefix?: string; // "From"
  suffix?: string; // "/ session"
  className?: string;
}) {
  if (amount === null || amount === undefined) return null;
  const formatted =
    currency === "ETB" ? `${amount.toLocaleString("en-US")} ETB` : `$${amount.toLocaleString("en-US")}`;
  return (
    <span className={cn("text-ink", className)}>
      {prefix && <span className="text-sm text-ink-muted">{prefix} </span>}
      <span className="whitespace-nowrap font-semibold">{formatted}</span>
      {suffix && <span className="text-sm text-ink-muted"> {suffix}</span>}
    </span>
  );
}

/**
 * The one page title (DES-04). "app" for signed-in and task pages, "marketing" for public information pages.
 * The browser-tab title is set by the app (useSeo in the website), from the same text.
 */
export function PageHeader({
  title,
  description,
  actions,
  size = "app",
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  size?: "app" | "marketing";
  className?: string;
}) {
  return (
    <div className={cn("mb-6 flex flex-wrap items-start justify-between gap-3", className)}>
      <div className="min-w-0">
        <h1
          className={cn(
            "font-bold tracking-tight text-navy",
            size === "marketing" ? "text-2xl sm:text-3xl" : "text-2xl",
          )}
        >
          {title}
        </h1>
        {description && <p className="mt-1 max-w-2xl text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
