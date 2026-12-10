// FR-25: 24/7 support: call center number, crisis lines, and chat with support agents (Socket.IO).
import type { CrisisLineDto } from "@healconnect/shared";
import { Alert, Button, Card, EmptyState, Field, Input, Textarea } from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, Phone, Send } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { useSocket } from "../../lib/socket";
import { useAuth } from "../auth/auth-context";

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
  const crisis = useQuery({
    queryKey: ["crisis-lines"],
    queryFn: () => api.get<{ lines: CrisisLineDto[]; callCenter: string | null }>("/crisis-lines"),
  });
  const [active, setActive] = React.useState<string | null>(null);
  const tickets = useQuery({
    queryKey: ["my-tickets"],
    queryFn: () => api.get<Ticket[]>("/support/tickets"),
    enabled: !!user,
  });
  return (
    <div className="hc-container max-w-3xl space-y-6 py-8">
      <div>
        <h1 className="text-2xl font-bold text-navy">{t("support.title")}</h1>
        <p className="text-ink-muted">{t("support.subtitle")}</p>
      </div>
      <Alert tone="danger">{t("support.crisisNote")}</Alert>
      <div className="grid gap-4 sm:grid-cols-2">
        {crisis.data?.callCenter && (
          <Card className="flex flex-col justify-between gap-3">
            <Phone className="h-6 w-6 text-teal" aria-hidden />
            <p className="font-semibold text-navy">{t("support.callUs")}</p>
            <Button asChild size="lg">
              <a href={`tel:${crisis.data.callCenter}`}>{crisis.data.callCenter}</a>
            </Button>
          </Card>
        )}
        <Card>
          <ul className="space-y-2">
            {crisis.data?.lines.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-2">
                <span className="text-sm text-ink">{l.name}</span>
                <a
                  href={`tel:${l.phone}`}
                  className="rounded-full bg-danger px-3 py-1 text-sm font-semibold text-white"
                >
                  {l.phone}
                </a>
              </li>
            ))}
          </ul>
        </Card>
      </div>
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
          <TicketChat id={active} onBack={() => setActive(null)} />
        ) : (
          <>
            <NewTicket onCreated={setActive} />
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

function TicketChat({ id, onBack }: { id: string; onBack: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const socket = useSocket();
  const key = React.useMemo(() => ["ticket", id], [id]);
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.get<{ messages: Msg[] }>(`/support/tickets/${id}/messages`),
  });
  const [text, setText] = React.useState("");
  const add = React.useCallback(
    (m: Msg) =>
      qc.setQueryData<{ messages: Msg[] }>(key, (old) =>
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
  const send = useMutation({
    mutationFn: () => api.post<Msg>(`/support/tickets/${id}/messages`, { body: text }),
    onSuccess: (m) => {
      setText("");
      add(m);
    },
  });
  return (
    <div className="mt-4">
      <Button variant="ghost" size="sm" onClick={onBack}>
        {t("common.back")}
      </Button>
      <div
        className="mt-2 max-h-[50vh] space-y-2 overflow-y-auto rounded-card bg-page p-3"
        aria-live="polite"
      >
        {q.data?.messages.length === 0 && <EmptyState title={t("support.noChats")} />}
        {q.data?.messages.map((m) => (
          <div key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[80%] rounded-2xl px-3.5 py-2 ${m.mine ? "bg-teal text-white" : "bg-surface shadow-soft"}`}
            >
              {!m.mine && <p className="text-xs font-semibold text-teal-dark">{t("support.team")}</p>}
              <p className="whitespace-pre-wrap">{m.body}</p>
            </div>
          </div>
        ))}
      </div>
      <form className="mt-3 flex gap-2" onSubmit={(e) => (e.preventDefault(), text.trim() && send.mutate())}>
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("session.chatPlaceholder")}
          aria-label={t("session.chatPlaceholder")}
        />
        <Button type="submit" size="icon" aria-label={t("session.send")} loading={send.isPending}>
          <Send className="h-5 w-5" />
        </Button>
      </form>
    </div>
  );
}
