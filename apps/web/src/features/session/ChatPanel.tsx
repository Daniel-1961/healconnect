// Secure chat: text and voice messages, typing indicator, read status (FR-14). Built on the shared chat
// (components/chat), so a message shows at once and a failed one can be sent again (SES-02).
import { Alert, Button } from "@healconnect/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Mic, Square } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import type { Socket } from "socket.io-client";
import { ChatComposer, type ChatItem, ChatThread, useOutbox } from "../../components/chat/Chat";
import { api } from "../../lib/api";

export interface ChatMessage {
  id: string;
  kind: "TEXT" | "VOICE" | "SYSTEM";
  body: string | null;
  voiceSeconds: number | null;
  mine: boolean;
  readAt: string | null;
  createdAt: string;
}

export function ChatPanel({
  sessionId,
  socket,
  otherName,
  className = "",
}: {
  sessionId: string;
  socket: Socket | null;
  otherName: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const key = React.useMemo(() => ["messages", sessionId], [sessionId]);
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.get<ChatMessage[]>(`/sessions/${sessionId}/messages`),
  });
  const [otherTyping, setOtherTyping] = React.useState(false);
  const typingTimer = React.useRef<ReturnType<typeof setTimeout>>();

  const add = React.useCallback(
    (m: ChatMessage) =>
      qc.setQueryData<ChatMessage[]>(key, (old = []) => (old.some((x) => x.id === m.id) ? old : [...old, m])),
    [qc, key],
  );

  React.useEffect(() => {
    if (!socket) return;
    const onMsg = (m: ChatMessage) => {
      add(m);
      if (!m.mine) socket.emit("session:read", { sessionId });
    };
    const onTyping = ({ typing }: { typing: boolean }) => setOtherTyping(typing);
    const onRead = ({ ids }: { ids: string[] }) =>
      qc.setQueryData<ChatMessage[]>(key, (old = []) =>
        old.map((m) => (ids.includes(m.id) ? { ...m, readAt: new Date().toISOString() } : m)),
      );
    socket.on("session:message", onMsg);
    socket.on("session:typing", onTyping);
    socket.on("session:read", onRead);
    socket.emit("session:read", { sessionId });
    return () => {
      socket.off("session:message", onMsg);
      socket.off("session:typing", onTyping);
      socket.off("session:read", onRead);
    };
  }, [socket, sessionId, add, qc, key]);

  // Live connection first; on a weak network, the REST endpoint. Either way the message is confirmed.
  const sendFn = React.useCallback(
    async (body: string) => {
      socket?.emit("session:typing", { sessionId, typing: false });
      // The server answers { ok, id }; the message itself comes back over the live connection
      const ack: { ok: boolean; id?: string } = socket?.connected
        ? await socket
            .timeout(10_000)
            .emitWithAck("session:message", { sessionId, body })
            .catch(() => ({ ok: false }))
        : { ok: false };
      if (ack.ok && ack.id) return { id: ack.id };
      return api.post<ChatMessage>(`/sessions/${sessionId}/messages`, { body });
    },
    [socket, sessionId],
  );
  const onSent = React.useCallback(
    (m: ChatMessage | { id: string }) => {
      if ("kind" in m) return void add(m);
      // Not arrived over the connection yet: load the list so the confirmed message shows
      if (!qc.getQueryData<ChatMessage[]>(key)?.some((x) => x.id === m.id))
        void qc.invalidateQueries({ queryKey: key });
    },
    [add, qc, key],
  );
  const [voiceError, setVoiceError] = React.useState<string>();
  const outbox = useOutbox(sendFn, onSent);

  const items: ChatItem[] = (q.data ?? []).map((m) => ({
    id: m.id,
    mine: m.mine,
    createdAt: m.createdAt,
    readAt: m.readAt,
    content:
      m.kind === "VOICE" ? (
        <VoiceMessage sessionId={sessionId} id={m.id} seconds={m.voiceSeconds ?? 0} />
      ) : (
        <span className="whitespace-pre-wrap break-words">{m.body}</span>
      ),
  }));

  return (
    <div className={`flex min-h-0 flex-col ${className}`}>
      <ChatThread
        className="flex-1 p-4"
        items={items}
        pending={outbox.pending}
        onRetry={outbox.retry}
        loading={q.isLoading}
        error={q.isError && !q.data}
        onReload={() => void q.refetch()}
        footer={
          otherTyping && (
            <p className="text-sm italic text-ink-muted">
              {otherName} {t("session.typing")}
            </p>
          )
        }
      />
      {voiceError && (
        <div className="flex items-start gap-2 border-t border-line bg-surface px-3 pt-3">
          <Alert tone="warning" className="flex-1 p-3 text-sm">
            {voiceError}
          </Alert>
          <Button variant="ghost" size="sm" onClick={() => setVoiceError(undefined)}>
            {t("common.close")}
          </Button>
        </div>
      )}
      <ChatComposer
        id={`chat-input-${sessionId}`}
        className="border-t border-line bg-surface p-3"
        onSend={outbox.send}
        onTyping={() => {
          socket?.emit("session:typing", { sessionId, typing: true });
          clearTimeout(typingTimer.current);
          typingTimer.current = setTimeout(
            () => socket?.emit("session:typing", { sessionId, typing: false }),
            2000,
          );
        }}
        before={
          <VoiceRecorder
            sessionId={sessionId}
            onError={setVoiceError}
            onSent={() => qc.invalidateQueries({ queryKey: key })}
          />
        }
      />
    </div>
  );
}

function VoiceMessage({ sessionId, id, seconds }: { sessionId: string; id: string; seconds: number }) {
  const { t } = useTranslation();
  const [src, setSrc] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  return src ? (
    <audio src={src} controls autoPlay className="h-10 max-w-[220px]" />
  ) : (
    <button
      type="button"
      className="flex min-h-touch items-center gap-2 text-left font-medium"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        setFailed(false);
        try {
          setSrc((await api.get<{ url: string }>(`/sessions/${sessionId}/voice/${id}`)).url);
        } catch {
          setFailed(true);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Mic className="h-4 w-4 shrink-0" aria-hidden />
      <span>
        {t("session.voiceMessage")} · {seconds}s
        {failed && <span className="block text-xs">{t("session.voiceLoadFailed")}</span>}
      </span>
    </button>
  );
}

/** Voice notes: a blocked microphone and a failed upload are both explained (SES-02). */
function VoiceRecorder({
  sessionId,
  onSent,
  onError: setError,
}: {
  sessionId: string;
  onSent: () => void;
  onError: (message: string | undefined) => void;
}) {
  const { t } = useTranslation();
  const [rec, setRec] = React.useState<MediaRecorder | null>(null);
  const started = React.useRef(0);
  if (typeof MediaRecorder === "undefined") return null;
  const start = async () => {
    setError(undefined);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      const name = (e as DOMException).name;
      setError(
        name === "NotAllowedError" || name === "SecurityError"
          ? t("session.micBlocked")
          : t("session.micMissing"),
      );
      return;
    }
    const mr = new MediaRecorder(stream, { audioBitsPerSecond: 24_000 }); // small files for slow networks
    const chunks: Blob[] = [];
    mr.ondataavailable = (e) => chunks.push(e.data);
    mr.onstop = async () => {
      stream.getTracks().forEach((tr) => tr.stop());
      const blob = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
      const form = new FormData();
      form.append("seconds", String(Math.round((Date.now() - started.current) / 1000)));
      form.append("file", blob, "voice.webm");
      try {
        await api.upload(`/sessions/${sessionId}/voice`, form);
        onSent();
      } catch {
        setError(t("session.voiceFailed"));
      }
    };
    started.current = Date.now();
    mr.start();
    setRec(mr);
    setTimeout(() => mr.state === "recording" && mr.stop(), 120_000);
  };
  return (
    <>
      {rec ? (
        <Button
          type="button"
          variant="danger"
          size="icon"
          aria-label={t("session.stopRecording")}
          onClick={() => (rec.stop(), setRec(null))}
        >
          <Square className="h-4 w-4" aria-hidden />
        </Button>
      ) : (
        <Button
          type="button"
          variant="secondary"
          size="icon"
          aria-label={t("session.recordVoice")}
          onClick={() => void start()}
        >
          <Mic className="h-5 w-5" aria-hidden />
        </Button>
      )}
    </>
  );
}
