// Form controls with inline validation (Prompt 0 rule 6).
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import * as RadioGroupPrimitive from "@radix-ui/react-radio-group";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { Check, ChevronDown, Eye, EyeOff } from "lucide-react";
import * as React from "react";
import { normalizePhone } from "@healconnect/shared";
import { cn } from "../lib/cn";

const controlBase =
  "w-full rounded-control border bg-surface px-3.5 text-base text-ink placeholder:text-ink-muted transition-colors focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/30 disabled:opacity-disabled";

/** Label + control + hint + error, wired with ids for screen readers. */
export function Field({
  label,
  hint,
  error,
  children,
  className,
  optionalLabel,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: string;
  children: React.ReactElement<{ id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string }>;
  className?: string;
  optionalLabel?: string;
}) {
  const autoId = React.useId();
  const id = children.props.id ?? autoId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className={cn("space-y-1", className)}>
      <label htmlFor={id} className="hc-label">
        {label}
        {optionalLabel && <span className="ml-1 font-normal text-ink-muted">({optionalLabel})</span>}
      </label>
      {React.cloneElement(children, {
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": [hintId, errorId].filter(Boolean).join(" ") || undefined,
      })}
      {hint && !error && (
        <p id={hintId} className="text-sm text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        controlBase,
        "min-h-touch",
        props["aria-invalid"] ? "border-danger" : "border-line-strong",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";

/** Password input with a 44px visibility toggle button. */
export const PasswordInput = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & {
    showLabel?: string;
    hideLabel?: string;
  }
>(({ className, showLabel = "Show password", hideLabel = "Hide password", ...props }, ref) => {
  const [visible, setVisible] = React.useState(false);
  return (
    <div className="relative">
      <Input ref={ref} type={visible ? "text" : "password"} className={cn("pr-11", className)} {...props} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? hideLabel : showLabel}
        aria-pressed={visible}
        className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-control text-ink-muted transition-colors hover:text-ink"
      >
        {visible ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
      </button>
    </div>
  );
});
PasswordInput.displayName = "PasswordInput";

/**
 * Phone number field (CON-13). Takes "0911 23 45 67", "0911-234567", "+251…" or "00…"; when the person leaves
 * the field, a number it understands is shown in international form, so they see what will be saved.
 */
export const PhoneInput = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
    value: string;
    onValueChange: (value: string) => void;
  }
>(({ value, onValueChange, onBlur, ...props }, ref) => (
  <Input
    ref={ref}
    type="tel"
    inputMode="tel"
    autoComplete="tel"
    {...props}
    value={value}
    onChange={(e) => onValueChange(e.target.value)}
    onBlur={(e) => {
      const n = normalizePhone(value);
      if (n !== value && /^\+[1-9]\d{7,14}$/.test(n)) onValueChange(n);
      onBlur?.(e);
    }}
  />
));
PhoneInput.displayName = "PhoneInput";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, rows = 4, ...props }, ref) => (
  <textarea
    ref={ref}
    rows={rows}
    className={cn(
      controlBase,
      "py-2.5",
      props["aria-invalid"] ? "border-danger" : "border-line-strong",
      className,
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";

/** Native select: lightest and most accessible option on cheap Android phones. */
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...props }, ref) => (
    <div className="relative">
      <select
        ref={ref}
        className={cn(
          controlBase,
          "min-h-touch appearance-none pr-10",
          props["aria-invalid"] ? "border-danger" : "border-line-strong",
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-muted"
        aria-hidden
      />
    </div>
  ),
);
Select.displayName = "Select";

export const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root> & { label?: React.ReactNode }
>(({ className, label, id, ...props }, ref) => {
  const autoId = React.useId();
  const cid = id ?? autoId;
  return (
    <div className="flex min-h-touch items-center gap-3">
      <CheckboxPrimitive.Root
        ref={ref}
        id={cid}
        className={cn(
          "flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 border-line-strong bg-surface data-[state=checked]:border-teal data-[state=checked]:bg-teal",
          className,
        )}
        {...props}
      >
        <CheckboxPrimitive.Indicator>
          <Check className="h-4 w-4 text-on-teal" strokeWidth={3} />
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
      {label && (
        <label htmlFor={cid} className="cursor-pointer text-base text-ink">
          {label}
        </label>
      )}
    </div>
  );
});
Checkbox.displayName = "Checkbox";

export function RadioGroup({
  options,
  value,
  onValueChange,
  name,
  className,
  layout = "list",
  "aria-label": ariaLabel,
}: {
  options: { value: string; label: React.ReactNode; description?: React.ReactNode }[];
  value?: string;
  onValueChange: (v: string) => void;
  name?: string;
  className?: string;
  layout?: "list" | "cards";
  "aria-label"?: string;
}) {
  return (
    <RadioGroupPrimitive.Root
      value={value}
      onValueChange={onValueChange}
      name={name}
      aria-label={ariaLabel}
      className={cn(layout === "cards" ? "grid gap-3" : "space-y-1", className)}
    >
      {options.map((o) => (
        <RadioGroupPrimitive.Item
          key={o.value}
          value={o.value}
          className={cn(
            "group flex w-full items-start gap-3 rounded-card border px-4 py-3 text-left transition-colors",
            "min-h-[52px] border-line bg-surface hover:border-teal/60 data-[state=checked]:border-teal data-[state=checked]:bg-teal-soft",
          )}
        >
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-line-strong group-data-[state=checked]:border-teal">
            <RadioGroupPrimitive.Indicator className="h-2.5 w-2.5 rounded-full bg-teal" />
          </span>
          <span>
            <span className="block font-medium text-ink">{o.label}</span>
            {o.description && <span className="mt-0.5 block text-sm text-ink-muted">{o.description}</span>}
          </span>
        </RadioGroupPrimitive.Item>
      ))}
    </RadioGroupPrimitive.Root>
  );
}

export const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root> & {
    label?: React.ReactNode;
    description?: React.ReactNode;
  }
>(({ className, label, description, id, ...props }, ref) => {
  const autoId = React.useId();
  const sid = id ?? autoId;
  return (
    <div className="flex min-h-touch items-center justify-between gap-4">
      {label && (
        <label htmlFor={sid} className="cursor-pointer">
          <span className="block font-medium text-ink">{label}</span>
          {description && <span className="block text-sm text-ink-muted">{description}</span>}
        </label>
      )}
      <SwitchPrimitive.Root
        ref={ref}
        id={sid}
        className={cn(
          // 48 x 28 visible, 64 x 44 to tap (the ::before extends the target)
          "relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full bg-line-strong transition-colors before:absolute before:-inset-x-2 before:-inset-y-2 before:content-[''] disabled:cursor-not-allowed disabled:opacity-disabled data-[state=checked]:bg-teal",
          className,
        )}
        {...props}
      >
        <SwitchPrimitive.Thumb className="block h-5 w-5 translate-x-1 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-6" />
      </SwitchPrimitive.Root>
    </div>
  );
});
Switch.displayName = "Switch";

/** Native date input with the Ethiopian date shown underneath (SRS 6 language and culture). */
export const DatePicker = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { ethiopianLabel?: string }
>(({ className, ethiopianLabel, ...props }, ref) => (
  <div>
    <Input ref={ref} type="date" className={className} {...props} />
    {ethiopianLabel && <p className="mt-1 text-sm text-ink-muted">{ethiopianLabel}</p>}
  </div>
));
DatePicker.displayName = "DatePicker";
