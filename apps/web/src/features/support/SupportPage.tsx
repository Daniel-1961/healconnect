// FR-25: 24/7 support: call center number, crisis lines, and chat with support agents (Socket.IO).
import { TIMEZONE_ADDIS, fmtPhone } from "@healconnect/shared";
import { Alert, Button, Field, Input, Textarea } from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, LifeBuoy, MessageCircle, Phone, Send, ShieldAlert } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { ChatComposer, type ChatItem, ChatThread, useOutbox } from "../../components/chat/Chat";
import { LoadError } from "../../components/Query";
import { useSocket } from "../../lib/socket";
import { useAuth } from "../auth/auth-context";
import { CrisisLineRow, useCrisisLines } from "./crisis";

interface Ticket {
  id: string;
  number: number;
  subject: string;
  status: string;
  updatedAt: string;
}
interface Msg {
  id: string;
  body: string;
  mine: boolean;
  createdAt: string;
}

const FULL_WIDTH = "w-full px-4 sm:px-6 lg:px-10 xl:px-14";

export default function SupportPage() {
  const { t } = useTranslation();
  const f = useFormat(TIMEZONE_ADDIS);
  const { user } = useAuth();
  const { lines, callCenter } = useCrisisLines();
  useSeo(t("support.title"), t("support.subtitle"));
  // ?ticket= opens a conversation directly, for example from the "Support replied" notification
  const [params] = useSearchParams();
  const [active, setActive] = React.useState<string | null>(params.get("ticket"));
  const tickets = useQuery({
    queryKey: ["my-tickets"],
    queryFn: () => api.get<Ticket[]>("/support/tickets"),
    enabled: !!user,
  });
  return (
    <div>
      {/* Full-width dark clinical support header */}
      <section className="relative overflow-hidden bg-inverse text-inverse-fg">
        <svg
          viewBox="0 0 1440 220"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <polygon points="0,220 420,75 940,185 1440,50 1440,220" className="fill-teal/15" />
          <polygon points="0,220 260,145 760,210 1220,100 1440,160 1440,220" className="fill-white/5" />
        </svg>
        <div className={`relative py-10 sm:py-12 ${FULL_WIDTH}`}>
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold uppercase tracking-wider text-white/90">
                <LifeBuoy className="h-3.5 w-3.5 text-[#38B2AC]" aria-hidden />
                {t("nav.support")}
              </span>
              <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
                {t("support.title")}
              </h1>
              <p className="mt-2 text-base text-white/80 sm:text-lg">{t("support.subtitle")}</p>
            </div>

            {callCenter && (
              <div className="flex flex-col gap-4 border border-white/15 bg-white/10 p-5 backdrop-blur-sm sm:flex-row sm:items-center sm:gap-6">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-teal text-white">
                    <Phone className="h-5 w-5" aria-hidden />
                  </span>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-[#7AD3C8]">
                      {t("crisis.available247")}
                    </p>
                    <p className="text-base font-semibold text-white">{t("support.callUs")}</p>
                  </div>
                </div>
                <Button asChild size="lg" className="rounded-full px-6">
                  <a href={`tel:${callCenter}`}>{fmtPhone(callCenter)}</a>
                </Button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Main 2-column full-width support workspace */}
      <div className={`py-8 sm:py-10 ${FULL_WIDTH}`}>
        <div className="grid items-start gap-6 lg:grid-cols-[1.35fr_1fr]">
          {/* Primary Support Chat & Tickets */}
          <section className="border border-line border-t-4 border-t-teal bg-surface shadow-soft">
            <div className="flex items-center justify-between gap-3 border-b border-line bg-page/60 px-5 py-4">
              <h2 className="flex items-center gap-2 text-base font-bold text-navy">
                <MessageCircle className="h-5 w-5 text-teal" aria-hidden />
                {t("support.chatTitle")}
              </h2>
              {active && (
                <Button variant="ghost" size="sm" className="rounded-full" onClick={() => setActive(null)}>
                  <ArrowLeft className="h-4 w-4" aria-hidden />
                  {t("common.back")}
                </Button>
              )}
            </div>

            <div className="p-5 sm:p-6">
              {!user ? (
                <div className="border border-line bg-page/50 p-6">
                  <p className="text-base text-ink">{t("support.loginToChat")}</p>
                  <Button asChild size="lg" className="mt-4 rounded-full px-6">
                    <Link to="/login?from=/support">{t("nav.login")}</Link>
                  </Button>
                </div>
              ) : active ? (
                <TicketChat id={active} onStartNew={() => setActive(null)} />
              ) : (
                <div className="space-y-8">
                  <NewTicket onCreated={setActive} />

                  {tickets.isError && !tickets.data && (
                    <LoadError headingLevel={3} onRetry={tickets.refetch} />
                  )}

                  {(tickets.data?.length ?? 0) > 0 && (
                    <div className="border-t border-line pt-6">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-navy">
                        {t("support.yourChats")}
                      </h3>
                      <ul className="mt-3 divide-y divide-line border border-line">
                        {tickets.data!.map((tk) => {
                          const closed = ["RESOLVED", "CLOSED"].includes(tk.status);
                          return (
                            <li key={tk.id}>
                              <button
                                type="button"
                                className="group flex min-h-touch w-full items-center justify-between gap-3 bg-surface px-4 py-3 text-left transition-colors hover:bg-page/50"
                                onClick={() => setActive(tk.id)}
                              >
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-navy group-hover:text-teal">
                                    #{tk.number} · {tk.subject}
                                  </p>
                                  <p className="mt-0.5 text-xs text-ink-muted">{f.date(tk.updatedAt)}</p>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <span
                                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                      closed
                                        ? "border border-line bg-page text-ink-muted"
                                        : "bg-teal-soft text-teal-dark"
                                    }`}
                                  >
                                    {closed ? t("support.statusClosed") : t("support.statusOpen")}
                                  </span>
                                  <ChevronRight
                                    className="h-4 w-4 text-ink-muted group-hover:text-teal"
                                    aria-hidden
                                  />
                                </div>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Right Rail: Urgent Help & Emergency Crisis Lines */}
          <aside aria-labelledby="crisis-heading" className="space-y-4">
            <Alert tone="danger" icon={ShieldAlert} className="rounded-none border-l-4 border-l-danger">
              <span id="crisis-heading" className="font-medium">
                {t("support.crisisNote")}
              </span>
            </Alert>

            <div className="border border-line bg-surface shadow-soft">
              <div className="flex items-center gap-2 bg-[#243E54] px-5 py-3.5 text-white dark:bg-[#162330]">
                <Phone className="h-4 w-4 text-[#7AD3C8]" aria-hidden />
                <h2 className="text-xs font-bold uppercase tracking-wider">{t("crisis.available247")}</h2>
              </div>
              <ul className="space-y-2.5 p-4">
                {lines.map((l) => (
                  <li key={l.id}>
                    <CrisisLineRow line={l} sharp />
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

function NewTicket({ onCreated }: { onCreated: (id: string) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [subject, setSubject] = React.useState("");
  const [body, setBody] = React.useState("");
  const create = useMutation({
    mutationFn: () => api.post<{ id: string }>("/support/tickets", { subject, body }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["my-tickets"] });
      onCreated(r.id);
    },
  });
  return (
    <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), create.mutate())}>
      {create.isError && <Alert tone="danger">{apiErrorMessage(t, create.error)}</Alert>}
      <Field label={t("support.subject")}>
        <Input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          minLength={3}
          maxLength={120}
          required
        />
      </Field>
      <Field label={t("support.message")}>
        <Textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} required />
      </Field>
      <Button
        type="submit"
        size="lg"
        className="rounded-full px-6"
        loading={create.isPending}
        disabled={subject.trim().length < 3 || !body.trim()}
      >
        <Send className="h-4 w-4" aria-hidden />
        {t("support.start")}
      </Button>
    </form>
  );
}

/**
 * One support conversation on the shared chat (SES-12, SES-16): messages show at once and can be sent
 * again, with times. A closed conversation offers a new one instead of a message box.
 */
function TicketChat({ id, onStartNew }: { id: string; onStartNew: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const socket = useSocket();
  const key = React.useMemo(() => ["ticket", id], [id]);
  const q = useQuery({
    queryKey: key,
    queryFn: () =>
      api.get<{ ticket: { status: string }; messages: Msg[] }>(`/support/tickets/${id}/messages`),
  });
  const add = React.useCallback(
    (m: Msg) =>
      qc.setQueryData<{ ticket: { status: string }; messages: Msg[] }>(key, (old) =>
        old && !old.messages.some((x) => x.id === m.id) ? { ...old, messages: [...old.messages, m] } : old,
      ),
    [qc, key],
  );
  React.useEffect(() => {
    if (!socket) return;
    const join = () => socket.emit("support:join", { ticketId: id });
    socket.on("connect", join);
    if (socket.connected) join();
    const onMsg = (m: Msg & { ticketId: string }) => m.ticketId === id && add(m);
    socket.on("support:message", onMsg);
    return () => {
      socket.off("connect", join);
      socket.off("support:message", onMsg);
    };
  }, [socket, id, add]);
  const sendFn = React.useCallback(
    (body: string) => api.post<Msg>(`/support/tickets/${id}/messages`, { body }),
    [id],
  );
  const outbox = useOutbox(sendFn, add);
  const closed = ["RESOLVED", "CLOSED"].includes(q.data?.ticket.status ?? "");
  const items: ChatItem[] = (q.data?.messages ?? []).map((m) => ({
    id: m.id,
    mine: m.mine,
    createdAt: m.createdAt,
    author: m.mine ? undefined : t("support.team"),
    content: <span className="whitespace-pre-wrap break-words">{m.body}</span>,
  }));

  return (
    <div>
      <ChatThread
        className="max-h-[55vh] border border-line bg-page p-4"
        items={items}
        pending={outbox.pending}
        onRetry={outbox.retry}
        loading={q.isLoading}
        error={q.isError && !q.data}
        onReload={() => void q.refetch()}
        emptyText={t("support.noChats")}
      />
      {closed ? (
        <div className="mt-4 border border-line bg-page/50 p-5 text-center">
          <p className="text-sm text-ink-muted">{t("support.closedNote")}</p>
          <Button className="mt-3 rounded-full" onClick={onStartNew}>
            {t("support.startNew")}
          </Button>
        </div>
      ) : (
        q.data && <ChatComposer id={`support-input-${id}`} className="mt-3" onSend={outbox.send} />
      )}
    </div>
  );
}
