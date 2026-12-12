// Secure chat: text and voice messages, typing indicator, read status (FR-14). Built on the shared chat
// (components/chat), so a message shows at once and a failed one can be sent again (SES-02).
import { ApiError } from "@healconnect/shared";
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

/**
 * Plays a voice note. Each tap asks for a fresh 5-minute link, so a link that expired while the
 * chat sat open, or a player that failed, just needs another tap. A note whose file is gone says so.
 */
function VoiceMessage({ sessionId, id, seconds }: { sessionId: string; id: string; seconds: number }) {
  const { t } = useTranslation();
  const [src, setSrc] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<"idle" | "busy" | "failed" | "gone">("idle");
  if (src) {
    return (
      <audio
        src={src}
        controls
        autoPlay
        preload="auto"
        className="h-10 max-w-[220px]"
        onError={() => (setSrc(null), setStatus("failed"))}
      />
    );
  }
  return (
    <button
      type="button"
      className="flex min-h-touch items-center gap-2 text-left font-medium"
      disabled={status === "busy" || status === "gone"}
      onClick={async () => {
        setStatus("busy");
        try {
          setSrc((await api.get<{ url: string }>(`/sessions/${sessionId}/voice/${id}`)).url);
          setStatus("idle");
        } catch (e) {
          setStatus(e instanceof ApiError && e.code === "VOICE_GONE" ? "gone" : "failed");
        }
      }}
    >
      <Mic className="h-4 w-4 shrink-0" aria-hidden />
      <span>
        {t("session.voiceMessage")} · {seconds}s
        {status === "failed" && <span className="block text-xs">{t("session.voiceLoadFailed")}</span>}
        {status === "gone" && <span className="block text-xs">{t("session.voiceGone")}</span>}
      </span>
    </button>
  );
}

// Formats the browser can record, best first; the server accepts all three
const RECORD_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
const extFor = (mime: string) => (mime.includes("ogg") ? "ogg" : mime.includes("mp4") ? "m4a" : "webm");

/**
 * Voice notes: a blocked microphone and a failed upload are both explained (SES-02). A recording
 * that is too short, or where the microphone gave only silence (muted, wrong device), is not sent.
 */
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
  const [elapsed, setElapsed] = React.useState(0);
  const cleanup = React.useRef<() => void>(() => {});
  // Leaving the call mid-recording releases the microphone and sends nothing
  React.useEffect(() => () => cleanup.current(), []);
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
    const mimeType = RECORD_TYPES.find((m) => MediaRecorder.isTypeSupported(m));
    // small files for slow networks
    const mr = new MediaRecorder(stream, { audioBitsPerSecond: 24_000, ...(mimeType ? { mimeType } : {}) });
    const chunks: Blob[] = [];
    const startedAt = Date.now();

    // Listen to the microphone while recording, to tell a real recording from silence
    let peak = 0;
    let audio: AudioContext | null = null;
    let meter: ReturnType<typeof setInterval> | undefined;
    try {
      audio = new AudioContext();
      const analyser = audio.createAnalyser();
      audio.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      meter = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        for (const s of samples) peak = Math.max(peak, Math.abs(s));
        setElapsed(Math.floor((Date.now() - startedAt) / 1000));
      }, 200);
    } catch {
      peak = 1; // no Web Audio: skip the silence check rather than block sending
      meter = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 500);
    }

    let discard = false;
    const limit = setTimeout(() => mr.state === "recording" && mr.stop(), 120_000);
    const release = () => {
      clearInterval(meter);
      clearTimeout(limit);
      void audio?.close().catch(() => {});
      stream.getTracks().forEach((tr) => tr.stop());
    };
    cleanup.current = () => {
      discard = true;
      if (mr.state !== "inactive") mr.stop();
      else release();
    };

    mr.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    mr.onstop = async () => {
      release();
      cleanup.current = () => {};
      setRec(null);
      setElapsed(0);
      if (discard) return;
      const ms = Date.now() - startedAt;
      const type = mr.mimeType || mimeType || "audio/webm";
      const blob = new Blob(chunks, { type });
      if (ms < 1000 || blob.size < 1000) return setError(t("session.voiceTooShort"));
      if (peak < 0.001) return setError(t("session.voiceSilent"));
      const form = new FormData();
      form.append("seconds", String(Math.max(1, Math.round(ms / 1000))));
      form.append("file", blob, `voice.${extFor(type)}`);
      try {
        await api.upload(`/sessions/${sessionId}/voice`, form);
        onSent();
      } catch {
        setError(t("session.voiceFailed"));
      }
    };
    // Deliver data every second, so a long note is not lost if the browser drops the final chunk
    mr.start(1000);
    setRec(mr);
  };

  return rec ? (
    <div className="flex items-center gap-2">
      <span className="text-sm tabular-nums text-danger" aria-live="off">
        {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
      </span>
      <Button
        type="button"
        variant="danger"
        size="icon"
        aria-label={t("session.stopRecording")}
        onClick={() => rec.state === "recording" && rec.stop()}
      >
        <Square className="h-4 w-4" aria-hidden />
      </Button>
    </div>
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
  );
}
