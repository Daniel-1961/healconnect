// Display components: Card, Badge, Avatar, Rating, Skeleton, EmptyState, ErrorState, Alert, Spinner, PriceTag.
import { AlertCircle, BadgeCheck, Inbox, Loader2, Star, type LucideIcon } from "lucide-react";
import * as React from "react";
import { cn } from "../lib/cn";
import { Button } from "./button";

export function Card({ className, as: Tag = "div", ...props }: React.HTMLAttributes<HTMLElement> & { as?: "div" | "section" | "article" | "li" }) {
  return <Tag className={cn("hc-card p-5", className)} {...props} />;
}

const badgeTones = {
  neutral: "bg-page text-ink-muted border-line",
  teal: "bg-teal-soft text-teal-dark border-teal/20",
  success: "bg-success/10 text-success border-success/20",
  warning: "bg-warning/10 text-warning border-warning/20",
  danger: "bg-danger-soft text-danger border-danger/20",
  navy: "bg-navy text-white border-navy",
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
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-sm font-medium", badgeTones[tone], className)}>
      {Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}
      {children}
    </span>
  );
}

export function VerifiedBadge({ label }: { label: string }) {
  return (
    <Badge tone="teal" icon={BadgeCheck}>
      {label}
    </Badge>
  );
}

export function Avatar({ name, src, size = 56, className }: { name: string; src?: string | null; size?: number; className?: string }) {
  const initials = name
    .replace(/^(Dr\.?\s+)/i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
  return src ? (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={cn("shrink-0 rounded-full object-cover", className)}
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      aria-hidden
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-teal-soft font-semibold text-teal-dark", className)}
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
}: {
  value: number;
  count?: number;
  onChange?: (v: number) => void;
  size?: number;
  label: string; // e.g. "Rating 4.5 out of 5"
  countLabel?: string; // e.g. "(23 reviews)"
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
            aria-label={`${n}`}
            onClick={() => onChange(n)}
            className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-teal-soft"
          >
            <Star className={cn("h-7 w-7", n <= value ? "fill-amber-400 text-amber-400" : "text-line")} />
          </button>
        ))}
      </div>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-sm text-ink-muted" aria-label={label} role="img">
      <Star className="fill-amber-400 text-amber-400" style={{ width: size, height: size }} aria-hidden />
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
    <div role="status" className={cn("flex items-center justify-center gap-2 py-8 text-ink-muted", className)}>
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-12 text-center", className)}>
      <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-teal-soft">
        <Icon className="h-7 w-7 text-teal" aria-hidden />
      </span>
      <h3 className="text-lg font-semibold text-navy">{title}</h3>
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
}: {
  title: string;
  description?: string;
  retryLabel?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div role="alert" className={cn("flex flex-col items-center px-6 py-12 text-center", className)}>
      <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-danger-soft">
        <AlertCircle className="h-7 w-7 text-danger" aria-hidden />
      </span>
      <h3 className="text-lg font-semibold text-navy">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-ink-muted">{description}</p>}
      {onRetry && retryLabel && (
        <Button variant="secondary" className="mt-5" onClick={onRetry}>
          {retryLabel}
        </Button>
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
    <div role={tone === "danger" ? "alert" : "status"} className={cn("flex gap-3 rounded-card border p-4", alertTones[tone], className)}>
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
  const formatted = currency === "ETB" ? `${amount.toLocaleString("en-US")} ETB` : `$${amount.toLocaleString("en-US")}`;
  return (
    <span className={cn("text-ink", className)}>
      {prefix && <span className="text-sm text-ink-muted">{prefix} </span>}
      <span className="font-semibold">{formatted}</span>
      {suffix && <span className="text-sm text-ink-muted"> {suffix}</span>}
    </span>
  );
}
