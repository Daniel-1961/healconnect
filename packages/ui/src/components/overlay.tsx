// Dialog, Drawer, Tabs and Toast.
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import * as ToastPrimitive from "@radix-ui/react-toast";
import { AlertTriangle, X } from "lucide-react";
import { Button } from "./button";
import { Field, Textarea } from "./form";
import * as React from "react";
import { cn } from "../lib/cn";

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  closeLabel,
  className,
  tone = "default",
  hideHeader = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  closeLabel: string;
  className?: string;
  tone?: "default" | "calm";
  hideHeader?: boolean;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-scrim/55 backdrop-blur-[2px] animate-fade-in" />
        <DialogPrimitive.Content
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 max-h-[92vh] overflow-y-auto rounded-t-2xl bg-surface shadow-lift animate-fade-in",
            !hideHeader && "p-6",
            "sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl",
            tone === "calm" && "bg-teal-soft",
            className,
          )}
        >
          {hideHeader ? (
            <>
              <DialogPrimitive.Title className="sr-only">{String(title)}</DialogPrimitive.Title>
              <DialogPrimitive.Description className="sr-only">
                {description ? String(description) : String(title)}
              </DialogPrimitive.Description>
            </>
          ) : (
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <DialogPrimitive.Title className="text-xl font-semibold text-navy">
                  {title}
                </DialogPrimitive.Title>
                {description ? (
                  <DialogPrimitive.Description className="mt-1 text-ink-muted">
                    {description}
                  </DialogPrimitive.Description>
                ) : (
                  <DialogPrimitive.Description className="sr-only">
                    {String(title)}
                  </DialogPrimitive.Description>
                )}
              </div>
              <DialogPrimitive.Close
                className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-page"
                aria-label={closeLabel}
              >
                <X className="h-5 w-5" />
              </DialogPrimitive.Close>
            </div>
          )}
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function Drawer({
  open,
  onOpenChange,
  title,
  children,
  closeLabel,
  side = "bottom",
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  children: React.ReactNode;
  closeLabel: string;
  side?: "bottom" | "right" | "left";
  footer?: React.ReactNode;
}) {
  const pos = {
    bottom: "inset-x-0 bottom-0 max-h-[88vh] rounded-t-2xl",
    right: "inset-y-0 right-0 w-[min(400px,90vw)]",
    left: "inset-y-0 left-0 w-[min(320px,85vw)]",
  }[side];
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-scrim/50 animate-fade-in" />
        <DialogPrimitive.Content
          className={cn("fixed z-50 flex flex-col bg-surface shadow-lift animate-fade-in", pos)}
        >
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <DialogPrimitive.Title className="text-lg font-semibold text-navy">{title}</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">{String(title)}</DialogPrimitive.Description>
            <DialogPrimitive.Close
              className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-page"
              aria-label={closeLabel}
            >
              <X className="h-5 w-5" />
            </DialogPrimitive.Close>
          </div>
          <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="border-t border-line px-5 py-3">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export const Tabs = TabsPrimitive.Root;
export const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={cn(
      "inline-flex w-full gap-1 overflow-x-auto rounded-card bg-teal-soft p-1 sm:w-auto",
      className,
    )}
    {...props}
  />
));
TabsList.displayName = "TabsList";
export const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "min-h-touch flex-1 whitespace-nowrap rounded-lg px-4 text-sm font-medium text-ink-muted transition-colors data-[state=active]:bg-surface data-[state=active]:text-navy data-[state=active]:shadow-soft sm:flex-none",
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = "TabsTrigger";
export const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  // With forceMount, inactive tabs stay in the page (hidden), so switching tabs never loses typing
  <TabsPrimitive.Content
    ref={ref}
    className={cn("mt-4 data-[state=inactive]:hidden", className)}
    {...props}
  />
));
TabsContent.displayName = "TabsContent";

// ---------- Toast ----------
type ToastTone = "default" | "success" | "error";
interface ToastItem {
  id: number;
  title: string;
  description?: string;
  tone: ToastTone;
}
const ToastContext = React.createContext<(t: Omit<ToastItem, "id" | "tone"> & { tone?: ToastTone }) => void>(
  () => {},
);

export function ToastProvider({ children, closeLabel }: { children: React.ReactNode; closeLabel: string }) {
  const [items, setItems] = React.useState<ToastItem[]>([]);
  const push = React.useCallback((t: Omit<ToastItem, "id" | "tone"> & { tone?: ToastTone }) => {
    setItems((prev) => [...prev, { ...t, tone: t.tone ?? "default", id: Date.now() + Math.random() }]);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      <ToastPrimitive.Provider swipeDirection="down" duration={5000}>
        {children}
        {items.map((t) => (
          <ToastPrimitive.Root
            key={t.id}
            onOpenChange={(open) => !open && setItems((prev) => prev.filter((x) => x.id !== t.id))}
            className={cn(
              "flex items-start gap-3 rounded-card border bg-surface p-4 shadow-lift animate-fade-in",
              t.tone === "error"
                ? "border-danger/40"
                : t.tone === "success"
                  ? "border-success/40"
                  : "border-line",
            )}
          >
            <div className="flex-1">
              <ToastPrimitive.Title className="font-semibold text-navy">{t.title}</ToastPrimitive.Title>
              {t.description && (
                <ToastPrimitive.Description className="text-sm text-ink-muted">
                  {t.description}
                </ToastPrimitive.Description>
              )}
            </div>
            <ToastPrimitive.Close
              aria-label={closeLabel}
              className="-my-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-page"
            >
              <X className="h-4 w-4" />
            </ToastPrimitive.Close>
          </ToastPrimitive.Root>
        ))}
        <ToastPrimitive.Viewport className="fixed bottom-4 left-1/2 z-[60] flex w-[min(420px,92vw)] -translate-x-1/2 flex-col gap-2 sm:bottom-6" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}

export const useToast = () => React.useContext(ToastContext);

// ---------- Popover (disclosure) ----------
/**
 * A button that shows a small panel below it, for menus with mixed content (links, a theme switch, log out).
 * Closes on Escape (focus returns to the button), on a click outside, and when focus leaves the panel.
 * Uses the disclosure pattern (aria-expanded), not role="menu", so any content inside stays valid.
 */
export function Popover({
  trigger,
  triggerLabel,
  children,
  align = "end",
  className,
  triggerClassName,
}: {
  trigger: React.ReactNode;
  /** Accessible name when the trigger shows only an icon */
  triggerLabel?: string;
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
  align?: "start" | "end";
  className?: string;
  triggerClassName?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const panelId = React.useId();
  const close = React.useCallback((focusButton = false) => {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(true);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  return (
    <div
      ref={rootRef}
      className="relative"
      onBlur={(e) => {
        if (open && !rootRef.current?.contains(e.relatedTarget as Node | null)) close();
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={triggerLabel}
        onClick={() => setOpen((o) => !o)}
        className={triggerClassName}
      >
        {trigger}
      </button>
      {open && (
        <div
          id={panelId}
          className={cn(
            "absolute top-full z-50 mt-2 w-72 rounded-card border border-line bg-surface p-2 shadow-lift animate-fade-in",
            align === "end" ? "right-0" : "left-0",
            className,
          )}
        >
          {typeof children === "function" ? children(() => close()) : children}
        </div>
      )}
    </div>
  );
}

// ---------- ConfirmDialog ----------
/**
 * Ask before an action that cannot be undone or affects someone else (review cause D).
 * Optional reason field: required when the other person is told why. Errors stay inside the dialog.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  closeLabel,
  onConfirm,
  tone = "default",
  loading,
  error,
  reason,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  closeLabel: string;
  onConfirm: (reason: string) => void;
  /** "danger": red confirm button and a warning icon */
  tone?: "default" | "danger";
  loading?: boolean;
  /** Shown in the dialog when the action failed; the dialog stays open */
  error?: string | null;
  reason?: { label: string; hint?: string; required?: boolean; minLength?: number; maxLength?: number };
  /** Extra content, e.g. what will happen */
  children?: React.ReactNode;
}) {
  const [text, setText] = React.useState("");
  React.useEffect(() => {
    if (!open) setText("");
  }, [open]);
  const min = reason?.required ? (reason.minLength ?? 3) : 0;
  const reasonOk = !reason || text.trim().length >= min;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !loading && onOpenChange(o)}
      title={
        <span className="flex items-start gap-2">
          {tone === "danger" && <AlertTriangle className="mt-1 h-5 w-5 shrink-0 text-danger" aria-hidden />}
          <span>{title}</span>
        </span>
      }
      description={description}
      closeLabel={closeLabel}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (reasonOk && !loading) onConfirm(text.trim());
        }}
      >
        {children}
        {reason && (
          <Field label={reason.label} hint={reason.hint}>
            <Textarea
              rows={3}
              value={text}
              maxLength={reason.maxLength}
              onChange={(e) => setText(e.target.value)}
              required={reason.required}
            />
          </Field>
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            type="submit"
            variant={tone === "danger" ? "danger" : "primary"}
            loading={loading}
            disabled={!reasonOk}
          >
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
