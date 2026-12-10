// One chat for session chat and support chat (SES-02, SES-16): a message shows at once as "Sending…",
// a failed one keeps its text and shows "Not sent. Tap to retry", and the history has loading and error
// states. Callers bring the transport (socket or REST) and any extra buttons, such as voice messages.
import { Button, Spinner } from "@healconnect/ui";
import { AlertCircle, Check, CheckCheck, Clock, Send } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useFormat } from "../../lib/format";
import { LoadError } from "../Query";

export interface ChatItem {
  id: string;
  mine: boolean;
  createdAt: string;
  /** Text, or any content such as a voice message player. */
  content: React.ReactNode;
  /** Shown above messages from the other side, for example "HealConnect team". */
  author?: string;
  /** Read by the other side; undefined when the chat has no read status. */
  readAt?: string | null;
}

interface Pending {
  id: string;
  body: string;
  failed: boolean;
}

/**
 * Messages on their way. `send` shows the message at once; when the server confirms it, it is removed
 * from here (the real message arrives through `onSent` or the live connection). A failure keeps it with
 * "Tap to retry".
 */
export function useOutbox<M>(sendFn: (body: string) => Promise<M>, onSent?: (m: M) => void) {
  const [pending, setPending] = React.useState<Pending[]>([]);
  const run = React.useCallback(
    async (p: Pending) => {
      setPending((xs) => xs.map((x) => (x.id === p.id ? { ...x, failed: false } : x)));
      try {
        const m = await sendFn(p.body);
        setPending((xs) => xs.filter((x) => x.id !== p.id));
        onSent?.(m);
      } catch {
        setPending((xs) => xs.map((x) => (x.id === p.id ? { ...x, failed: true } : x)));
      }
    },
    [sendFn, onSent],
  );
  const send = React.useCallback(
    (body: string) => {
      const p = { id: `tmp-${Date.now()}-${Math.random().toString(36).slice(2)}`, body, failed: false };
      setPending((xs) => [...xs, p]);
      void run(p);
    },
    [run],
  );
  const retry = React.useCallback(
    (id: string) => {
      const p = pending.find((x) => x.id === id);
      if (p) void run(p);
    },
    [pending, run],
  );
  return { pending, send, retry };
}

export function ChatThread({
  items,
  pending = [],
  onRetry,
  loading,
  error,
  onReload,
  emptyText,
  footer,
  className = "",
}: {
  items: ChatItem[];
  pending?: Pending[];
  onRetry?: (id: string) => void;
  loading?: boolean;
  /** The history could not be loaded (and nothing is shown yet). */
  error?: boolean;
  onReload?: () => void;
  emptyText?: string;
  /** Under the last message, for example "typing…". */
  footer?: React.ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  const f = useFormat();
  const ref = React.useRef<HTMLDivElement>(null);
  const count = items.length + pending.length;
  React.useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [count, footer]);

  return (
    <div ref={ref} className={`space-y-2 overflow-y-auto ${className}`} aria-live="polite">
      {loading && (
        <div className="py-6">
          <Spinner label={t("common.loading")} />
        </div>
      )}
      {error && !loading && <LoadError headingLevel={3} onRetry={() => onReload?.()} />}
      {!loading && !error && count === 0 && emptyText && (
        <p className="py-6 text-center text-sm text-ink-muted">{emptyText}</p>
      )}
      {items.map((m) => (
        <Bubble key={m.id} mine={m.mine} author={m.author}>
          {m.content}
          <span
            className={`mt-0.5 flex items-center justify-end gap-1 text-[11px] ${m.mine ? "text-on-teal/80" : "text-ink-muted"}`}
          >
            {f.isToday(m.createdAt) ? f.time(m.createdAt) : f.dateTime(m.createdAt)}
            {m.mine &&
              m.readAt !== undefined &&
              (m.readAt ? (
                <CheckCheck className="h-3.5 w-3.5" aria-label={t("session.read")} />
              ) : (
                <Check className="h-3.5 w-3.5" aria-hidden />
              ))}
          </span>
        </Bubble>
      ))}
      {pending.map((p) => (
        <div key={p.id} className="flex justify-end">
          {p.failed ? (
            <button
              type="button"
              onClick={() => onRetry?.(p.id)}
              className="max-w-[80%] rounded-2xl rounded-br-sm border border-danger bg-danger-soft px-3.5 py-2 text-left text-ink"
            >
              <span className="block whitespace-pre-wrap break-words">{p.body}</span>
              <span className="mt-0.5 flex items-center justify-end gap-1 text-xs font-medium text-danger">
                <AlertCircle className="h-3.5 w-3.5" aria-hidden />
                {t("session.notSent")}
              </span>
            </button>
          ) : (
            <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-teal/70 px-3.5 py-2 text-on-teal">
              <p className="whitespace-pre-wrap break-words">{p.body}</p>
              <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-on-teal/90">
                <Clock className="h-3.5 w-3.5" aria-hidden />
                {t("session.sending")}
              </p>
            </div>
          )}
        </div>
      ))}
      {footer}
    </div>
  );
}

function Bubble({ mine, author, children }: { mine: boolean; author?: string; children: React.ReactNode }) {
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div
        className={`flex max-w-[80%] flex-col rounded-2xl px-3.5 py-2 ${mine ? "rounded-br-sm bg-teal text-on-teal" : "rounded-bl-sm bg-surface text-ink shadow-soft"}`}
      >
        {!mine && author && <span className="text-xs font-semibold text-teal-dark">{author}</span>}
        {children}
      </div>
    </div>
  );
}

/** The text box and Send button. Enter sends, Shift+Enter makes a new line. */
export function ChatComposer({
  onSend,
  onTyping,
  before,
  id,
  className = "",
}: {
  onSend: (body: string) => void;
  onTyping?: () => void;
  /** Buttons before the text box, for example the voice recorder. */
  before?: React.ReactNode;
  id: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const [text, setText] = React.useState("");
  const submit = () => {
    const body = text.trim();
    if (!body) return;
    onSend(body);
    setText("");
  };
  return (
    <form
      className={`flex items-end gap-2 ${className}`}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {before}
      <label className="sr-only" htmlFor={id}>
        {t("session.chatPlaceholder")}
      </label>
      <textarea
        id={id}
        rows={1}
        value={text}
        maxLength={4000}
        placeholder={t("session.chatPlaceholder")}
        onChange={(e) => {
          setText(e.target.value);
          onTyping?.();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
        className="max-h-32 min-h-touch flex-1 resize-none rounded-control border border-line-strong bg-page px-3 py-2.5 text-base focus:border-teal focus:outline-none"
      />
      <Button type="submit" size="icon" aria-label={t("session.send")} disabled={!text.trim()}>
        <Send className="h-5 w-5" aria-hidden />
      </Button>
    </form>
  );
}
