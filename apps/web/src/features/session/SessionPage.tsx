// Session screen: waiting room -> call or chat -> end screen. Very simple and calm (Prompt 9).
import type { ApiError, SessionJoinDto } from "@healconnect/shared";
import { Alert, Button, Card, Dialog, Drawer, RadioGroup, Spinner, useToast } from "@healconnect/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  FileText,
  Flag,
  LifeBuoy,
  Lock,
  MessageCircle,
  PhoneOff,
  X,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { useCrisis } from "../../components/crisis-context";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
import { useSocket } from "../../lib/socket";
import { useNow } from "../../lib/useNow";
import { useAuth } from "../auth/auth-context";
import { ReviewDialog } from "../reviews/ReviewDialog";
import { type CallCredentials, CallView } from "./CallView";
import { ChatPanel } from "./ChatPanel";
import { ProToolsDrawer } from "./ProToolsDrawer";

type Join = SessionJoinDto & { status: string; clientId?: string; canPrescribe?: boolean };

export default function SessionPage() {
  const { bookingId } = useParams();
  const { t } = useTranslation();
  const { user } = useAuth();
  const toast = useToast();
  const openCrisis = useCrisis();
  const join = useQuery({
    queryKey: ["join", bookingId],
    queryFn: () => api.get<Join>(`/sessions/by-booking/${bookingId}/join`),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const socket = useSocket(!!join.data);
  const [status, setStatus] = React.useState<string>("WAITING");
  const [presence, setPresence] = React.useState({ client: false, professional: false });
  const [ended, setEnded] = React.useState(false);
  const [chatOpen, setChatOpen] = React.useState(false);
  const [notesOpen, setNotesOpen] = React.useState(false);
  const [reportOpen, setReportOpen] = React.useState(false);
  // SES-01: hanging up asks first; leaving keeps the session open so either side can rejoin
  const [confirmLeave, setConfirmLeave] = React.useState(false);
  const [left, setLeft] = React.useState(false);
  const [callKey, setCallKey] = React.useState(0);
  // Messages that arrive while the chat is closed during a call (SES-09)
  const [unread, setUnread] = React.useState(0);
  const chatOpenRef = React.useRef(chatOpen);
  chatOpenRef.current = chatOpen;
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
    const onMessage = (m: { mine?: boolean }) => !m.mine && !chatOpenRef.current && setUnread((n) => n + 1);
    socket.on("session:message", onMessage);
    return () => {
      socket.off("connect", doJoin);
      socket.off("session:status");
      socket.off("session:presence");
      socket.off("session:message", onMessage);
    };
  }, [socket, j]);

  const minutesLeft = j ? Math.ceil((new Date(j.endsAt).getTime() - now) / 60_000) : 0;
  React.useEffect(() => {
    if (status === "LIVE" && minutesLeft <= 5 && minutesLeft > 0 && !warned.current) {
      warned.current = true;
      toast({ title: t("session.fiveMinutes") });
    }
  }, [minutesLeft, status, toast, t]);

  const start = useMutation({
    mutationFn: () => api.post(`/sessions/${j!.sessionId}/start`),
    onSuccess: () => setStatus("LIVE"),
  });
  const endForBoth = useMutation({
    mutationFn: () => api.post(`/sessions/${j!.sessionId}/end`),
    onSuccess: () => {
      setConfirmLeave(false);
      setEnded(true);
    },
    // If ending fails, say so and stay in the session (SES-01)
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const leaveForNow = () => {
    setConfirmLeave(false);
    setLeft(true);
  };
  const rejoin = () => {
    setLeft(false);
    setCallKey((k) => k + 1);
  };
  // A fresh LiveKit token for reconnecting (the API client renews the 15-minute login token first if needed)
  const getCredentials = React.useCallback(async (): Promise<CallCredentials> => {
    try {
      const fresh = await api.get<Join>(`/sessions/by-booking/${bookingId}/join`);
      return { url: fresh.livekitUrl, token: fresh.token };
    } catch (e) {
      if ((e as ApiError).code === "SESSION_OVER") setEnded(true);
      throw e;
    }
  }, [bookingId]);

  if (join.isLoading) return <Spinner label={t("session.joining")} className="py-32" />;
  if (join.isError)
    return (
      <CannotJoin
        error={join.error as ApiError}
        retrying={join.isFetching}
        onRetry={() => void join.refetch()}
        backTo={user?.role === "PROFESSIONAL" ? "/pro/bookings" : "/bookings"}
      />
    );
  if (!j) return null;
  if (ended) return <EndScreen j={j} />;
  if (left)
    return (
      <Centered>
        <PhoneOff className="mx-auto h-12 w-12 text-teal" aria-hidden />
        <h1 className="mt-4 text-2xl font-bold text-navy">{t("session.leftTitle")}</h1>
        <p className="mt-2 text-ink-muted">{t("session.leftBody")}</p>
        <div className="mt-6 grid gap-2">
          <Button size="lg" onClick={rejoin}>
            {t("session.rejoin")}
          </Button>
          {j.role === "professional" && (
            <Button variant="danger" loading={endForBoth.isPending} onClick={() => endForBoth.mutate()}>
              {t("session.endForBoth")}
            </Button>
          )}
          <Button asChild variant="ghost">
            <Link to={j.role === "professional" ? "/pro/bookings" : "/bookings"}>{t("common.back")}</Link>
          </Button>
        </div>
      </Centered>
    );

  const isPro = j.role === "professional";
  const otherHere = isPro ? presence.client : presence.professional;
  const live = status === "LIVE";

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-page">
      <header className="flex items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-navy">{j.otherName}</p>
          <p className="flex items-center gap-1.5 whitespace-nowrap text-xs text-ink-muted">
            {live && minutesLeft > 0 && (
              <span className="font-semibold text-navy">
                {t("session.timeLeft", { minutes: minutesLeft })}
              </span>
            )}
            <Lock className="h-3 w-3 shrink-0" aria-hidden />
            <span className={live ? "sr-only sm:not-sr-only" : ""}>{t("session.noRecording")}</span>
          </p>
        </div>
        <div className="flex items-center gap-1">
          {j.type !== "CHAT" && (
            <Button
              variant="ghost"
              size="icon"
              className="relative"
              aria-label={
                unread > 0
                  ? `${t("session.chat")} (${t("session.newMessages", { count: unread })})`
                  : t("session.chat")
              }
              onClick={() => {
                setUnread(0);
                setChatOpen(true);
              }}
            >
              <MessageCircle className="h-5 w-5" aria-hidden />
              {unread > 0 && (
                <span
                  className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-on-danger"
                  aria-hidden
                >
                  {unread > 9 ? "9+" : unread}
                </span>
              )}
            </Button>
          )}
          {isPro && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("session.toolsTitle")}
              onClick={() => setNotesOpen(true)}
            >
              <FileText className="h-5 w-5" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("session.report")}
            onClick={() => setReportOpen(true)}
          >
            <Flag className="h-5 w-5" />
          </Button>
          {!isPro && (
            <Button variant="ghost" size="sm" className="text-danger" onClick={openCrisis}>
              {t("crisis.button")}
            </Button>
          )}
          {j.type === "CHAT" && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("session.leave")}
              onClick={() => setConfirmLeave(true)}
            >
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
              <h1 className="mt-6 text-2xl font-bold text-navy">
                {otherHere ? t("session.clientWaiting", { name: j.otherName }) : j.otherName}
              </h1>
              <Button size="lg" className="mt-6" loading={start.isPending} onClick={() => start.mutate()}>
                {t("session.startSession")}
              </Button>
            </>
          ) : (
            <>
              <h1 className="mt-6 text-2xl font-bold text-navy">{t("session.waitingTitle")}</h1>
              <p className="mt-2 max-w-sm text-ink-muted">{t("session.waitingBody")}</p>
              {/* A few minutes past the start: what to do now (SES-05) */}
              {now > new Date(j.startsAt).getTime() + LATE_AFTER_MS && (
                <Alert
                  tone="info"
                  icon={LifeBuoy}
                  title={t("session.lateTitle")}
                  className="mt-6 max-w-sm text-left"
                >
                  <p>{t("session.lateBody")}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setChatOpen(true)}>
                      {t("session.sendMessage")}
                    </Button>
                    <Button asChild size="sm" variant="secondary">
                      <Link to="/support">{t("session.contactSupport")}</Link>
                    </Button>
                  </div>
                </Alert>
              )}
            </>
          )}
          {/* Leave the waiting room; the session stays open to come back to */}
          <Button variant="ghost" className="mt-4" onClick={leaveForNow}>
            {t("session.leave")}
          </Button>
        </div>
      ) : j.type === "CHAT" ? (
        <ChatPanel sessionId={j.sessionId} socket={socket} otherName={j.otherName} className="flex-1" />
      ) : (
        <CallView
          key={callKey}
          initial={{ url: j.livekitUrl, token: j.token }}
          getCredentials={getCredentials}
          voiceOnlySession={j.type === "VOICE"}
          otherName={j.otherName}
          onHangUp={() => setConfirmLeave(true)}
        />
      )}

      <Drawer
        open={chatOpen}
        onOpenChange={setChatOpen}
        title={t("session.chat")}
        closeLabel={t("common.close")}
        side="right"
      >
        <ChatPanel
          sessionId={j.sessionId}
          socket={socket}
          otherName={j.otherName}
          className="-mx-5 -my-4 h-[calc(100vh-4rem)]"
        />
      </Drawer>
      {isPro && (
        <ProToolsDrawer
          open={notesOpen}
          onOpenChange={setNotesOpen}
          sessionId={j.sessionId}
          clientId={j.clientId}
          canPrescribe={j.canPrescribe}
        />
      )}
      <ReportDialog open={reportOpen} onOpenChange={setReportOpen} sessionId={j.sessionId} />
      <Dialog
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        title={t("session.leaveTitle")}
        description={isPro ? t("session.leaveBodyPro") : t("session.leaveBodyClient")}
        closeLabel={t("session.stay")}
      >
        <div className="grid gap-2">
          <Button variant="secondary" size="lg" onClick={leaveForNow}>
            {t("session.leaveForNow")}
          </Button>
          {isPro && (
            <Button
              variant="danger"
              size="lg"
              loading={endForBoth.isPending}
              onClick={() => endForBoth.mutate()}
            >
              {t("session.endForBoth")}
            </Button>
          )}
          <Button variant="ghost" onClick={() => setConfirmLeave(false)}>
            {t("session.stay")}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

const LATE_AFTER_MS = 5 * 60_000;

/**
 * Why the session cannot be opened, in the reader's language, with Try again (SES-07). When it is only too
 * early, a countdown runs and the page joins by itself when the room opens.
 */
function CannotJoin({
  error,
  retrying,
  onRetry,
  backTo,
}: {
  error: ApiError;
  retrying: boolean;
  onRetry: () => void;
  backTo: string;
}) {
  const { t } = useTranslation();
  const opensAt =
    error.code === "TOO_EARLY"
      ? Date.parse((error.details as { opensAt?: string } | undefined)?.opensAt ?? "")
      : NaN;
  const waiting = Number.isFinite(opensAt);
  const now = useNow(waiting ? 1000 : 60_000);
  const left = waiting ? Math.max(0, opensAt - now) : 0;
  const tried = React.useRef(false);
  React.useEffect(() => {
    // A second's margin so the server's clock agrees
    if (waiting && left === 0 && !tried.current) {
      tried.current = true;
      const id = setTimeout(onRetry, 1000);
      return () => clearTimeout(id);
    }
  }, [waiting, left, onRetry]);
  const title =
    error.code === "TOO_EARLY"
      ? t("session.tooEarly")
      : error.code === "SESSION_OVER"
        ? t("session.ended")
        : apiErrorMessage(t, error);
  return (
    <Centered>
      <Clock className="mx-auto h-12 w-12 text-teal" aria-hidden />
      <h1 className="mt-4 text-xl font-bold text-navy">{title}</h1>
      {waiting && left > 0 && (
        <p className="mt-2 text-ink-muted">
          <span role="timer" className="font-semibold tabular-nums text-navy">
            {t("session.opensIn", { time: clock(left) })}
          </span>
          <span className="block">{t("session.joinsByItself")}</span>
        </p>
      )}
      <div className="mt-6 grid gap-2">
        {error.code !== "SESSION_OVER" && (
          <Button size="lg" loading={retrying} onClick={onRetry}>
            {t("common.retry")}
          </Button>
        )}
        <Button asChild variant="ghost">
          <Link to={backTo}>{t("common.back")}</Link>
        </Button>
      </div>
    </Centered>
  );
}

/** "9:05" or "1:02:05". */
function clock(ms: number) {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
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

function ReportDialog({
  open,
  onOpenChange,
  sessionId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  sessionId: string;
}) {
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
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("session.reportTitle")}
      closeLabel={t("common.close")}
    >
      <RadioGroup
        value={reason}
        onValueChange={setReason}
        options={reasons.map((r) => ({ value: r, label: t(`session.reasons.${r}`) }))}
        aria-label={t("session.reportTitle")}
      />
      <Button block className="mt-4" loading={send.isPending} onClick={() => send.mutate()}>
        {t("common.submit")}
      </Button>
    </Dialog>
  );
}
