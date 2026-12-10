// Secure chat: text and voice messages, typing indicator, read status (FR-14).
import { Button } from "@healconnect/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCheck, Mic, Send, Square } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import type { Socket } from "socket.io-client";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";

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
  const f = useFormat();
  const qc = useQueryClient();
  const key = ["messages", sessionId];
  const { data: messages = [] } = useQuery({
    queryKey: key,
    queryFn: () => api.get<ChatMessage[]>(`/sessions/${sessionId}/messages`),
  });
  const [text, setText] = React.useState("");
  const [otherTyping, setOtherTyping] = React.useState(false);
  const listRef = React.useRef<HTMLDivElement>(null);
  const typingTimer = React.useRef<ReturnType<typeof setTimeout>>();

  React.useEffect(() => {
    if (!socket) return;
    const onMsg = (m: ChatMessage) => {
      qc.setQueryData<ChatMessage[]>(key, (old = []) => (old.some((x) => x.id === m.id) ? old : [...old, m]));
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, sessionId]);

  React.useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length, otherTyping]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setText("");
    socket?.emit("session:typing", { sessionId, typing: false });
    const ack = socket?.connected
      ? await socket.emitWithAck("session:message", { sessionId, body }).catch(() => ({ ok: false }))
      : { ok: false };
    if (!ack.ok) {
      // Weak network fallback: REST
      await api.post(`/sessions/${sessionId}/messages`, { body });
      await qc.invalidateQueries({ queryKey: key });
    }
  };

  return (
    <div className={`flex min-h-0 flex-col ${className}`}>
      <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto p-4" aria-live="polite">
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[80%] rounded-2xl px-3.5 py-2 ${m.mine ? "rounded-br-sm bg-teal text-on-teal" : "rounded-bl-sm bg-surface text-ink shadow-soft"}`}
            >
              {m.kind === "VOICE" ? (
                <VoiceMessage sessionId={sessionId} id={m.id} seconds={m.voiceSeconds ?? 0} />
              ) : (
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
              )}
              <p
                className={`mt-0.5 flex items-center justify-end gap-1 text-[11px] ${m.mine ? "text-on-teal/80" : "text-ink-muted"}`}
              >
                {f.time(m.createdAt)}
                {m.mine &&
                  (m.readAt ? (
                    <CheckCheck className="h-3.5 w-3.5" aria-label={t("session.read")} />
                  ) : (
                    <Check className="h-3.5 w-3.5" aria-hidden />
                  ))}
              </p>
            </div>
          </div>
        ))}
        {otherTyping && (
          <p className="text-sm italic text-ink-muted">
            {otherName} {t("session.typing")}
          </p>
        )}
      </div>
      <form
        className="flex items-end gap-2 border-t border-line bg-surface p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <VoiceRecorder sessionId={sessionId} onSent={() => qc.invalidateQueries({ queryKey: key })} />
        <label className="sr-only" htmlFor="chat-input">
          {t("session.chatPlaceholder")}
        </label>
        <textarea
          id="chat-input"
          rows={1}
          value={text}
          maxLength={4000}
          placeholder={t("session.chatPlaceholder")}
          onChange={(e) => {
            setText(e.target.value);
            socket?.emit("session:typing", { sessionId, typing: true });
            clearTimeout(typingTimer.current);
            typingTimer.current = setTimeout(
              () => socket?.emit("session:typing", { sessionId, typing: false }),
              2000,
            );
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          className="max-h-32 min-h-touch flex-1 resize-none rounded-control border border-line-strong bg-page px-3 py-2.5 text-base focus:border-teal focus:outline-none"
        />
        <Button type="submit" size="icon" aria-label={t("session.send")} disabled={!text.trim()}>
          <Send className="h-5 w-5" />
        </Button>
      </form>
    </div>
  );
}

function VoiceMessage({ sessionId, id, seconds }: { sessionId: string; id: string; seconds: number }) {
  const { t } = useTranslation();
  const [src, setSrc] = React.useState<string | null>(null);
  return src ? (
    <audio src={src} controls autoPlay className="h-10 max-w-[220px]" />
  ) : (
    <button
      type="button"
      className="flex min-h-touch items-center gap-2 font-medium"
      onClick={async () => setSrc((await api.get<{ url: string }>(`/sessions/${sessionId}/voice/${id}`)).url)}
    >
      <Mic className="h-4 w-4" aria-hidden />
      {t("session.voiceMessage")} · {seconds}s
    </button>
  );
}

function VoiceRecorder({ sessionId, onSent }: { sessionId: string; onSent: () => void }) {
  const { t } = useTranslation();
  const [rec, setRec] = React.useState<MediaRecorder | null>(null);
  const started = React.useRef(0);
  if (typeof MediaRecorder === "undefined") return null;
  const start = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mr = new MediaRecorder(stream, { audioBitsPerSecond: 24_000 }); // small files for slow networks
    const chunks: Blob[] = [];
    mr.ondataavailable = (e) => chunks.push(e.data);
    mr.onstop = async () => {
      stream.getTracks().forEach((tr) => tr.stop());
      const blob = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
      const form = new FormData();
      form.append("seconds", String(Math.round((Date.now() - started.current) / 1000)));
      form.append("file", blob, "voice.webm");
      await api.upload(`/sessions/${sessionId}/voice`, form).catch(() => undefined);
      onSent();
    };
    started.current = Date.now();
    mr.start();
    setRec(mr);
    setTimeout(() => mr.state === "recording" && mr.stop(), 120_000);
  };
  return rec ? (
    <Button
      type="button"
      variant="danger"
      size="icon"
      aria-label={t("session.stopRecording")}
      onClick={() => (rec.stop(), setRec(null))}
    >
      <Square className="h-4 w-4" />
    </Button>
  ) : (
    <Button
      type="button"
      variant="secondary"
      size="icon"
      aria-label={t("session.recordVoice")}
      onClick={() => void start()}
    >
      <Mic className="h-5 w-5" />
    </Button>
  );
}
