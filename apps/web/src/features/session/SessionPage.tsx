// Session screen: waiting room -> call or chat -> end screen. Very simple and calm (Prompt 9).
import type { ApiError, SessionJoinDto } from "@healconnect/shared";
import { Button, Card, Dialog, Drawer, RadioGroup, Spinner, Textarea, useToast } from "@healconnect/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock, FileText, Flag, Lock, MessageCircle, X } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { useCrisis } from "../../components/crisis-context";
import { api } from "../../lib/api";
import { useSocket } from "../../lib/socket";
import { useAuth } from "../auth/auth-context";
import { ReviewDialog } from "../reviews/ReviewDialog";
import { CallView } from "./CallView";
import { ChatPanel } from "./ChatPanel";

type Join = SessionJoinDto & { status: string };

export default function SessionPage() {
  const { bookingId } = useParams();
  const { t } = useTranslation();
  const { user } = useAuth();
  const toast = useToast();
  const openCrisis = useCrisis();
  const join = useQuery({ queryKey: ["join", bookingId], queryFn: () => api.get<Join>(`/sessions/by-booking/${bookingId}/join`), retry: false, refetchOnWindowFocus: false });
  const socket = useSocket(!!join.data);
  const [status, setStatus] = React.useState<string>("WAITING");
  const [presence, setPresence] = React.useState({ client: false, professional: false });
  const [ended, setEnded] = React.useState(false);
  const [chatOpen, setChatOpen] = React.useState(false);
  const [notesOpen, setNotesOpen] = React.useState(false);
  const [reportOpen, setReportOpen] = React.useState(false);
  const [now, setNow] = React.useState(Date.now());
  const warned = React.useRef(false);
  const j = join.data;

  React.useEffect(() => {
    if (j) setStatus(j.status);
  }, [j]);
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);
  React.useEffect(() => {
    if (!socket || !j) return;
    const doJoin = () => socket.emit("session:join", { sessionId: j.sessionId });
    socket.on("connect", doJoin);
    if (socket.connected) doJoin();
    socket.on("session:status", ({ status: s }: { status: string }) => {
      setStatus(s);
      if (s === "ENDED") setEnded(true);
    });
    socket.on("session:presence", setPresence);
    return () => {
      socket.off("connect", doJoin);
      socket.off("session:status");
      socket.off("session:presence");
    };
  }, [socket, j]);

  const minutesLeft = j ? Math.ceil((new Date(j.endsAt).getTime() - now) / 60_000) : 0;
  React.useEffect(() => {
    if (status === "LIVE" && minutesLeft <= 5 && minutesLeft > 0 && !warned.current) {
      warned.current = true;
      toast({ title: t("session.fiveMinutes") });
    }
  }, [minutesLeft, status, toast, t]);

  const start = useMutation({ mutationFn: () => api.post(`/sessions/${j!.sessionId}/start`), onSuccess: () => setStatus("LIVE") });
  const leave = async () => {
    if (j?.role === "professional") await api.post(`/sessions/${j.sessionId}/end`).catch(() => undefined);
    setEnded(true);
  };

  if (join.isLoading) return <Spinner label={t("session.joining")} className="py-32" />;
  if (join.isError) {
    const e = join.error as ApiError;
    return (
      <Centered>
        <Clock className="mx-auto h-12 w-12 text-teal" aria-hidden />
        <h1 className="mt-4 text-xl font-bold text-navy">{e.code === "TOO_EARLY" ? t("session.tooEarly") : e.code === "SESSION_OVER" ? t("session.ended") : e.message}</h1>
        <Button asChild className="mt-6">
          <Link to={user?.role === "PROFESSIONAL" ? "/pro/bookings" : "/bookings"}>{t("common.back")}</Link>
        </Button>
      </Centered>
    );
  }
  if (!j) return null;
  if (ended) return <EndScreen j={j} />;

  const isPro = j.role === "professional";
  const otherHere = isPro ? presence.client : presence.professional;
  const live = status === "LIVE";

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-page">
      <header className="flex items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-navy">{j.otherName}</p>
          <p className="flex items-center gap-1.5 whitespace-nowrap text-xs text-ink-muted">
            {live && minutesLeft > 0 && <span className="font-semibold text-navy">{t("session.timeLeft", { minutes: minutesLeft })}</span>}
            <Lock className="h-3 w-3 shrink-0" aria-hidden />
            <span className={live ? "sr-only sm:not-sr-only" : ""}>{t("session.noRecording")}</span>
          </p>
        </div>
        <div className="flex items-center gap-1">
          {j.type !== "CHAT" && (
            <Button variant="ghost" size="icon" aria-label={t("session.chat")} onClick={() => setChatOpen(true)}>
              <MessageCircle className="h-5 w-5" />
            </Button>
          )}
          {isPro && (
            <Button variant="ghost" size="icon" aria-label={t("session.notes")} onClick={() => setNotesOpen(true)}>
              <FileText className="h-5 w-5" />
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label={t("session.report")} onClick={() => setReportOpen(true)}>
            <Flag className="h-5 w-5" />
          </Button>
          {!isPro && (
            <Button variant="ghost" size="sm" className="text-danger" onClick={openCrisis}>
              {t("crisis.button")}
            </Button>
          )}
          {j.type === "CHAT" && (
            <Button variant="ghost" size="icon" aria-label={t("session.leave")} onClick={leave}>
              <X className="h-5 w-5" />
            </Button>
          )}
        </div>
      </header>

      {!live ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <span className="flex h-32 w-32 animate-breathe items-center justify-center rounded-full bg-teal-soft">
            <span className="h-16 w-16 rounded-full bg-teal/30" />
          </span>
          {isPro ? (
            <>
              <h1 className="mt-6 text-2xl font-bold text-navy">{otherHere ? t("session.clientWaiting", { name: j.otherName }) : j.otherName}</h1>
              <Button size="lg" className="mt-6" loading={start.isPending} onClick={() => start.mutate()}>
                {t("session.startSession")}
              </Button>
            </>
          ) : (
            <>
              <h1 className="mt-6 text-2xl font-bold text-navy">{t("session.waitingTitle")}</h1>
              <p className="mt-2 max-w-sm text-ink-muted">{t("session.waitingBody")}</p>
            </>
          )}
        </div>
      ) : j.type === "CHAT" ? (
        <ChatPanel sessionId={j.sessionId} socket={socket} otherName={j.otherName} className="flex-1" />
      ) : (
        <CallView url={j.livekitUrl} token={j.token} voiceOnly={j.type === "VOICE"} otherName={j.otherName} onLeave={leave} />
      )}

      <Drawer open={chatOpen} onOpenChange={setChatOpen} title={t("session.chat")} closeLabel={t("common.close")} side="right">
        <ChatPanel sessionId={j.sessionId} socket={socket} otherName={j.otherName} className="-mx-5 -my-4 h-[calc(100vh-4rem)]" />
      </Drawer>
      {isPro && <NotesDrawer open={notesOpen} onOpenChange={setNotesOpen} sessionId={j.sessionId} />}
      <ReportDialog open={reportOpen} onOpenChange={setReportOpen} sessionId={j.sessionId} />
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="hc-container flex justify-center py-20">
      <Card className="max-w-md p-8 text-center">{children}</Card>
    </div>
  );
}

function EndScreen({ j }: { j: Join }) {
  const { t } = useTranslation();
  const [review, setReview] = React.useState(false);
  const isPro = j.role === "professional";
  return (
    <Centered>
      <CheckCircle2 className="mx-auto h-14 w-14 text-teal" aria-hidden />
      <h1 className="mt-4 text-2xl font-bold text-navy">{t("session.ended")}</h1>
      {!isPro && <p className="mt-2 text-ink-muted">{t("session.endedBody")}</p>}
      <div className="mt-6 grid gap-2">
        {isPro ? (
          <Button asChild size="lg">
            <Link to="/pro">{t("pro.dashboard")}</Link>
          </Button>
        ) : (
          <>
            <Button asChild size="lg">
              <Link to="/bookings">{t("session.bookFollowUp")}</Link>
            </Button>
            <Button variant="secondary" size="lg" onClick={() => setReview(true)}>
              {t("session.rate")}
            </Button>
          </>
        )}
      </div>
      {review && <ReviewDialog sessionId={j.sessionId} onClose={() => setReview(false)} />}
    </Centered>
  );
}

function NotesDrawer({ open, onOpenChange, sessionId }: { open: boolean; onOpenChange: (o: boolean) => void; sessionId: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const q = useQuery({ queryKey: ["notes", sessionId], queryFn: () => api.get<{ body: string }>(`/sessions/${sessionId}/notes`), enabled: open });
  const [body, setBody] = React.useState("");
  React.useEffect(() => {
    if (q.data) setBody(q.data.body);
  }, [q.data]);
  const save = useMutation({ mutationFn: () => api.put(`/sessions/${sessionId}/notes`, { body }), onSuccess: () => toast({ title: t("common.saved"), tone: "success" }) });
  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t("session.notes")}
      closeLabel={t("common.close")}
      side="right"
      footer={
        <Button block onClick={() => save.mutate()} loading={save.isPending} disabled={!body.trim()}>
          {t("common.save")}
        </Button>
      }
    >
      <p className="mb-3 flex items-center gap-2 text-sm text-ink-muted">
        <Lock className="h-4 w-4" aria-hidden />
        {t("session.notesHint")}
      </p>
      <Textarea rows={16} value={body} onChange={(e) => setBody(e.target.value)} aria-label={t("session.notes")} />
    </Drawer>
  );
}

function ReportDialog({ open, onOpenChange, sessionId }: { open: boolean; onOpenChange: (o: boolean) => void; sessionId: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [reason, setReason] = React.useState("connection");
  const send = useMutation({
    mutationFn: () => api.post(`/sessions/${sessionId}/report`, { reason }),
    onSuccess: () => {
      onOpenChange(false);
      toast({ title: t("session.reportSent"), tone: "success" });
    },
  });
  const reasons = ["audio", "video", "connection", "behavior", "other"];
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("session.reportTitle")} closeLabel={t("common.close")}>
      <RadioGroup value={reason} onValueChange={setReason} options={reasons.map((r) => ({ value: r, label: t(`session.reasons.${r}`) }))} aria-label={t("session.reportTitle")} />
      <Button block className="mt-4" loading={send.isPending} onClick={() => send.mutate()}>
        {t("common.submit")}
      </Button>
    </Dialog>
  );
}

