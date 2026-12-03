// Session screen (FR-14): video/voice with LiveKit, chat over Socket.IO (stored encrypted on the server).
// Screenshots and screen recording are blocked here (FLAG_SECURE on Android, capture protection on iOS).
import {
  registerGlobals,
  AudioSession,
  LiveKitRoom,
  useTracks,
  VideoTrack,
  isTrackReference,
} from "@livekit/react-native";
import { type SessionJoinDto } from "@healconnect/shared";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { usePreventScreenCapture } from "expo-screen-capture";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { FlatList, KeyboardAvoidingView, Platform, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Track } from "livekit-client";
import { Button, Loading, Text } from "../../src/components/ui";
import { api } from "../../src/lib/api";
import { connectSocket } from "../../src/lib/socket";
import { colors, radius, spacing } from "../../src/theme";

registerGlobals();

interface ChatMessage {
  id: string;
  body: string | null;
  mine: boolean;
  createdAt: string;
}

function Stage() {
  const tracks = useTracks([Track.Source.Camera], { onlySubscribed: false });
  const refs = tracks.filter(isTrackReference);
  const remote = refs.find((r) => !r.participant.isLocal);
  const local = refs.find((r) => r.participant.isLocal);
  return (
    <View style={{ flex: 1, backgroundColor: colors.navy }}>
      {remote ? <VideoTrack trackRef={remote} style={{ flex: 1 }} /> : null}
      {local ? (
        <VideoTrack
          trackRef={local}
          style={{
            position: "absolute",
            right: 12,
            top: 12,
            width: 110,
            height: 160,
            borderRadius: radius.card,
          }}
          mirror
        />
      ) : null}
    </View>
  );
}

function Chat({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [text, setText] = React.useState("");
  const socket = React.useMemo(() => connectSocket(), []);
  React.useEffect(() => {
    void api
      .get<ChatMessage[]>(`/sessions/${sessionId}/messages`)
      .then(setMessages)
      .catch(() => undefined);
    socket.emit("session:join", { sessionId });
    socket.on("session:message", (m: ChatMessage) =>
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m])),
    );
    socket.emit("session:read", { sessionId });
    return () => void socket.disconnect();
  }, [sessionId, socket]);
  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setText("");
    const ack = (await socket.emitWithAck("session:message", { sessionId, body }).catch(() => null)) as {
      ok: boolean;
      message?: ChatMessage;
    } | null;
    if (!ack?.ok) {
      const m = await api.post<ChatMessage>(`/sessions/${sessionId}/messages`, { body });
      setMessages((prev) => [...prev, m]);
    }
  };
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <FlatList
        data={messages}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: spacing.md, gap: 8 }}
        renderItem={({ item }) => (
          <View
            style={{
              alignSelf: item.mine ? "flex-end" : "flex-start",
              maxWidth: "80%",
              backgroundColor: item.mine ? colors.teal : colors.surface,
              borderRadius: radius.card,
              padding: 10,
            }}
          >
            <Text style={{ color: item.mine ? "#fff" : colors.ink }}>{item.body ?? ""}</Text>
          </View>
        )}
      />
      <View
        style={{
          flexDirection: "row",
          gap: 8,
          padding: spacing.sm,
          borderTopWidth: 1,
          borderColor: colors.line,
          backgroundColor: colors.surface,
        }}
      >
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={t("session.chatPlaceholder")}
          accessibilityLabel={t("session.chatPlaceholder")}
          style={{
            flex: 1,
            minHeight: 44,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: radius.control,
            paddingHorizontal: 12,
          }}
          maxLength={2000}
          multiline
        />
        <Button title={t("session.send")} onPress={() => void send()} disabled={!text.trim()} />
      </View>
    </KeyboardAvoidingView>
  );
}

/** Private notes, only for the professional (FR-14). Saved encrypted on the server. */
function Notes({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const [body, setBody] = React.useState("");
  const [saved, setSaved] = React.useState(false);
  React.useEffect(
    () =>
      void api
        .get<{ body: string }>(`/sessions/${sessionId}/notes`)
        .then((n) => setBody(n.body))
        .catch(() => undefined),
    [sessionId],
  );
  return (
    <View style={{ flex: 1, padding: spacing.md, gap: spacing.sm }}>
      <Text muted size={14}>
        {t("session.notesHint")}
      </Text>
      <TextInput
        value={body}
        onChangeText={(v) => (setBody(v), setSaved(false))}
        multiline
        accessibilityLabel={t("session.notes")}
        style={{
          flex: 1,
          textAlignVertical: "top",
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: radius.control,
          padding: 12,
          backgroundColor: colors.surface,
        }}
      />
      <Button
        title={saved ? t("common.saved") : t("common.save")}
        onPress={() => void api.put(`/sessions/${sessionId}/notes`, { body }).then(() => setSaved(true))}
        disabled={!body.trim()}
      />
    </View>
  );
}

export default function SessionScreen() {
  usePreventScreenCapture();
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  const { t } = useTranslation();
  const [panel, setPanel] = React.useState<"video" | "chat" | "notes">("video");
  const join = useQuery({
    queryKey: ["join", bookingId],
    queryFn: () => api.get<SessionJoinDto>(`/sessions/by-booking/${bookingId}/join`),
    retry: false,
  });
  React.useEffect(() => {
    void AudioSession.startAudioSession();
    return () => void AudioSession.stopAudioSession();
  }, []);
  if (join.isError) {
    return (
      <SafeAreaView style={{ flex: 1, padding: spacing.lg, gap: spacing.md, justifyContent: "center" }}>
        <Text>{join.error instanceof Error ? join.error.message : t("session.connectFailed")}</Text>
        <Button title={t("common.close")} variant="secondary" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }
  const j = join.data;
  if (!j) return <Loading label={t("mobile.connecting")} />;
  const chatOnly = j.type === "CHAT";
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.page }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          padding: spacing.sm,
        }}
      >
        <Text weight="semibold" style={{ flex: 1 }}>
          {j.otherName}
        </Text>
        {!chatOnly && (
          <Button
            title={panel === "video" ? t("session.chat") : t("session.video")}
            variant="secondary"
            onPress={() => setPanel(panel === "video" ? "chat" : "video")}
          />
        )}
        {j.role === "professional" && (
          <Button
            title={t("session.notes")}
            variant="ghost"
            onPress={() => setPanel(panel === "notes" ? (chatOnly ? "chat" : "video") : "notes")}
          />
        )}
        <Button title={t("session.leave")} variant="danger" onPress={() => router.back()} />
      </View>
      <Text muted size={12} style={{ paddingHorizontal: spacing.sm }}>
        {t("mobile.screenProtected")}
      </Text>
      {chatOnly ? (
        panel === "notes" ? (
          <Notes sessionId={j.sessionId} />
        ) : (
          <Chat sessionId={j.sessionId} />
        )
      ) : (
        <LiveKitRoom
          serverUrl={j.livekitUrl}
          token={j.token}
          connect
          audio
          video={j.type === "VIDEO"}
          options={{ adaptiveStream: { pixelDensity: "screen" }, dynacast: true }}
        >
          {panel === "chat" ? (
            <Chat sessionId={j.sessionId} />
          ) : panel === "notes" ? (
            <Notes sessionId={j.sessionId} />
          ) : (
            <Stage />
          )}
        </LiveKitRoom>
      )}
    </SafeAreaView>
  );
}
