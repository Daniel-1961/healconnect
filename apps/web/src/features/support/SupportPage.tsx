// FR-25: 24/7 support: call center number, crisis lines, and chat with support agents (Socket.IO).
import { fmtPhone } from "@healconnect/shared";
import { Alert, Button, Card, Field, Input, PageHeader, Textarea } from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, Phone } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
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

export default function SupportPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { lines, callCenter } = useCrisisLines();
  // ?ticket= opens a conversation directly, for example from the "Support replied" notification
  const [params] = useSearchParams();
  const [active, setActive] = React.useState<string | null>(params.get("ticket"));
  const tickets = useQuery({
    queryKey: ["my-tickets"],
    queryFn: () => api.get<Ticket[]>("/support/tickets"),
    enabled: !!user,
  });
  return (
    <div className="hc-container-reading space-y-6 py-8">
      <PageHeader title={t("support.title")} description={t("support.subtitle")} className="mb-0" />
      {callCenter && (
        <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-2 font-semibold text-navy">
            <Phone className="h-5 w-5 text-teal" aria-hidden />
            {t("support.callUs")}
          </p>
          <Button asChild size="lg">
            <a href={`tel:${callCenter}`}>{fmtPhone(callCenter)}</a>
          </Button>
        </Card>
      )}
      <section aria-labelledby="crisis-heading" className="space-y-3">
        <Alert tone="danger">
          <span id="crisis-heading">{t("support.crisisNote")}</span>
        </Alert>
        <ul className="space-y-2">
          {lines.map((l) => (
            <li key={l.id}>
              <CrisisLineRow line={l} />
            </li>
          ))}
        </ul>
      </section>
      <Card>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-navy">
          <MessageCircle className="h-5 w-5 text-teal" aria-hidden />
          {t("support.chatTitle")}
        </h2>
        {!user ? (
          <div className="mt-3">
            <p className="text-ink-muted">{t("support.loginToChat")}</p>
            <Button asChild className="mt-3">
              <Link to="/login?from=/support">{t("nav.login")}</Link>
            </Button>
          </div>
        ) : active ? (
          <TicketChat id={active} onBack={() => setActive(null)} onStartNew={() => setActive(null)} />
        ) : (
          <>
            <NewTicket onCreated={setActive} />
            {tickets.isError && !tickets.data && (
              <div className="mt-6">
                <LoadError headingLevel={3} onRetry={tickets.refetch} />
              </div>
            )}
            {(tickets.data?.length ?? 0) > 0 && (
              <div className="mt-6">
                <h3 className="font-semibold text-navy">{t("support.yourChats")}</h3>
                <ul className="mt-2 divide-y divide-line">
                  {tickets.data!.map((tk) => (
                    <li key={tk.id}>
                      <button
                        type="button"
                        className="flex min-h-touch w-full items-center justify-between py-2 text-left hover:text-teal"
                        onClick={() => setActive(tk.id)}
                      >
                        <span>
                          #{tk.number} · {tk.subject}
                        </span>
                        <span className="text-sm text-ink-muted">
                          {["RESOLVED", "CLOSED"].includes(tk.status)
                            ? t("support.statusClosed")
                            : t("support.statusOpen")}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </Card>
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
    <form className="mt-4 space-y-3" onSubmit={(e) => (e.preventDefault(), create.mutate())}>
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
        <Textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} required />
      </Field>
      <Button type="submit" loading={create.isPending} disabled={subject.trim().length < 3 || !body.trim()}>
        {t("support.start")}
      </Button>
    </form>
  );
}

/**
 * One support conversation on the shared chat (SES-12, SES-16): messages show at once and can be sent
 * again, with times. A closed conversation offers a new one instead of a message box.
 */
function TicketChat({ id, onBack, onStartNew }: { id: string; onBack: () => void; onStartNew: () => void }) {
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
    <div className="mt-4">
      <Button variant="ghost" size="sm" onClick={onBack}>
        {t("common.back")}
      </Button>
      <ChatThread
        className="mt-2 max-h-[50vh] rounded-card bg-page p-3"
        items={items}
        pending={outbox.pending}
        onRetry={outbox.retry}
        loading={q.isLoading}
        error={q.isError && !q.data}
        onReload={() => void q.refetch()}
        emptyText={t("support.noChats")}
      />
      {closed ? (
        <div className="mt-3 rounded-card border border-line p-4 text-center">
          <p className="text-ink-muted">{t("support.closedNote")}</p>
          <Button className="mt-3" onClick={onStartNew}>
            {t("support.startNew")}
          </Button>
        </div>
      ) : (
        q.data && <ChatComposer id={`support-input-${id}`} className="mt-3" onSend={outbox.send} />
      )}
    </div>
  );
}
