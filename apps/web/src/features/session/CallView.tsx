// Video/voice call with LiveKit (loaded only on this screen to keep other pages light). FR-14, Prompt 9.
// Built for weak mobile networks:
// - LiveKit resumes short drops by itself; if the connection is lost for good, we rejoin with a fresh token
//   (SES-03), and every second attempt forces the TURN relay (TLS/443) for networks that block call traffic.
// - The user's microphone and camera choices are kept and applied again after every reconnect (SES-04).
// - A connection that stays poor switches the call to voice by itself (FR-14); the camera can come back later.
import { Alert, Button } from "@healconnect/ui";
import { AudioLines, Mic, MicOff, PhoneOff, Video, VideoOff, WifiOff } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import type { Room, RemoteTrack, RemoteTrackPublication, RoomConnectOptions } from "livekit-client";

export interface CallCredentials {
  url: string;
  token: string;
}

type Phase = "connecting" | "connected" | "reconnecting" | "failed";

/** Poor or lost connection for this long switches the call to voice. */
export const AUTO_VOICE_AFTER_MS = 8_000;
/** After the user turns the camera back on, wait this long before switching to voice again. */
const AUTO_VOICE_COOLDOWN_MS = 30_000;
const MAX_CONNECT_ATTEMPTS = 8;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function CallView({
  initial,
  getCredentials,
  voiceOnlySession,
  otherName,
  onHangUp,
}: {
  initial: CallCredentials;
  /** Fresh LiveKit token from the API (the API client renews the login token when needed). */
  getCredentials: () => Promise<CallCredentials>;
  voiceOnlySession: boolean;
  otherName: string;
  onHangUp: () => void;
}) {
  const { t } = useTranslation();
  const roomRef = React.useRef<Room | null>(null);
  const remoteVideo = React.useRef<HTMLVideoElement>(null);
  const localVideo = React.useRef<HTMLVideoElement>(null);
  const audioHolder = React.useRef<HTMLDivElement>(null);
  // What the user wants, kept across reconnects (SES-04). The UI state below mirrors it.
  const wantMic = React.useRef(true);
  const wantCamera = React.useRef(!voiceOnlySession);
  const stopped = React.useRef(false);
  const poorSince = React.useRef<number | null>(null);
  const autoVoiceAllowedAt = React.useRef(0);
  const credentials = React.useRef(initial);

  const [phase, setPhase] = React.useState<Phase>("connecting");
  const [muted, setMuted] = React.useState(false);
  const [voiceOnly, setVoiceOnly] = React.useState(voiceOnlySession);
  const [autoVoice, setAutoVoice] = React.useState(false);
  const [poor, setPoor] = React.useState(false);
  const [otherHere, setOtherHere] = React.useState(false);
  const [otherVideo, setOtherVideo] = React.useState(false);
  const [attemptKey, setAttemptKey] = React.useState(0);
  // A blocked or missing microphone or camera gets its own instructions (SES-08)
  const [mediaError, setMediaError] = React.useState<MediaProblem | null>(null);
  // "Failed" after the call was up means it dropped: shown as "Call disconnected. Rejoin" (SES-09)
  const everConnected = React.useRef(false);

  /** Make the room match what the user chose (after joining, after every reconnect, after a toggle). */
  const applyMedia = React.useCallback(
    async (room: Room) => {
      const lk = await import("livekit-client");
      const ok = await room.localParticipant
        .setMicrophoneEnabled(wantMic.current)
        .then(() => true)
        .catch((e: unknown) => {
          if (wantMic.current) setMediaError(blocked(e) ? "micBlocked" : "micMissing");
          return false;
        });
      if (ok) setMediaError((m) => (m === "micBlocked" || m === "micMissing" ? null : m));
      if (!voiceOnlySession) {
        await room.localParticipant.setCameraEnabled(wantCamera.current).catch((e: unknown) => {
          if (!wantCamera.current) return;
          // No camera: the call carries on with voice, and says why
          wantCamera.current = false;
          setVoiceOnly(true);
          setMediaError(blocked(e) ? "camBlocked" : "camMissing");
        });
        const cam = room.localParticipant.getTrackPublication(lk.Track.Source.Camera);
        if (wantCamera.current && cam?.track && localVideo.current) cam.track.attach(localVideo.current);
      }
      // Voice mode also stops downloading the other person's video, to save data on a weak network
      room.remoteParticipants.forEach((p) =>
        p.videoTrackPublications.forEach((pub) => pub.setSubscribed(wantCamera.current)),
      );
    },
    [voiceOnlySession],
  );

  const goVoice = React.useCallback(
    (auto: boolean) => {
      wantCamera.current = false;
      setVoiceOnly(true);
      setAutoVoice(auto);
      setOtherVideo(false);
      if (roomRef.current) void applyMedia(roomRef.current);
    },
    [applyMedia],
  );

  // ---- Connect, reconnect, rejoin ----
  React.useEffect(() => {
    stopped.current = false;
    let disposed = false;
    const live = (room: Room) => !disposed && roomRef.current === room;

    async function joinRoom(): Promise<void> {
      const lk = await import("livekit-client");
      for (let attempt = 0; attempt < MAX_CONNECT_ATTEMPTS && !disposed; attempt++) {
        if (attempt > 0) {
          await sleep(Math.min(1000 * 2 ** attempt, 15_000));
          if (disposed) return;
          // A fresh token each time: the old one may be refused, and this also renews the login (SES-03)
          credentials.current = await getCredentials().catch(() => credentials.current);
        }
        const room = new lk.Room({
          adaptiveStream: true, // only download the video size that is shown
          dynacast: true, // pause video layers nobody watches
          videoCaptureDefaults: { resolution: lk.VideoPresets.h360.resolution },
          publishDefaults: { simulcast: true, videoCodec: "vp8" },
        });
        roomRef.current = room;
        let joined = false; // only a room that was connected rejoins on disconnect (not a failed attempt)
        if (audioHolder.current) audioHolder.current.innerHTML = "";
        const others = () => live(room) && setOtherHere(room.remoteParticipants.size > 0);
        room
          .on(lk.RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
            if (track.kind === lk.Track.Kind.Video && remoteVideo.current) {
              track.attach(remoteVideo.current);
              setOtherVideo(!track.isMuted);
            }
            if (track.kind === lk.Track.Kind.Audio && audioHolder.current)
              audioHolder.current.appendChild(track.attach());
          })
          .on(lk.RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
            track.detach();
            if (track.kind === lk.Track.Kind.Video) setOtherVideo(false);
          })
          .on(lk.RoomEvent.TrackMuted, (pub, p) => {
            if (!p.isLocal && pub.kind === lk.Track.Kind.Video) setOtherVideo(false);
          })
          .on(lk.RoomEvent.TrackUnmuted, (pub, p) => {
            if (!p.isLocal && pub.kind === lk.Track.Kind.Video) setOtherVideo(true);
          })
          // A camera published while we are in voice mode is not downloaded
          .on(lk.RoomEvent.TrackPublished, (pub: RemoteTrackPublication) => {
            if (pub.kind === lk.Track.Kind.Video && !wantCamera.current) pub.setSubscribed(false);
          })
          .on(lk.RoomEvent.ParticipantConnected, others)
          .on(lk.RoomEvent.ParticipantDisconnected, others)
          .on(lk.RoomEvent.ConnectionQualityChanged, (quality, participant) => {
            if (!participant.isLocal || !live(room)) return;
            const bad = quality === lk.ConnectionQuality.Poor || quality === lk.ConnectionQuality.Lost;
            if (bad) poorSince.current ??= Date.now();
            else poorSince.current = null;
            setPoor(bad);
          })
          .on(lk.RoomEvent.Reconnecting, () => {
            if (!live(room)) return;
            poorSince.current ??= Date.now(); // a dropped connection counts as a poor one
            setPhase("reconnecting");
          })
          .on(lk.RoomEvent.SignalReconnecting, () => live(room) && setPhase("reconnecting"))
          .on(lk.RoomEvent.Reconnected, () => {
            if (!live(room)) return;
            // Back online: count from now (a quality event follows if the connection is still poor)
            poorSince.current = null;
            setPhase("connected");
            void applyMedia(room); // never come back with the microphone or camera the user turned off
          })
          .on(lk.RoomEvent.Disconnected, (reason) => {
            if (!live(room) || stopped.current || !joined) return;
            const final = [
              lk.DisconnectReason.CLIENT_INITIATED,
              lk.DisconnectReason.DUPLICATE_IDENTITY, // joined from another tab or device
              lk.DisconnectReason.PARTICIPANT_REMOVED,
              lk.DisconnectReason.ROOM_DELETED,
            ];
            if (reason !== undefined && final.includes(reason)) {
              setPhase("failed");
              return;
            }
            // LiveKit could not resume the connection: join again with a fresh token
            poorSince.current ??= Date.now();
            setPhase("reconnecting");
            void joinRoom();
          });
        // Every second attempt goes through the TURN relay only (networks that block direct call traffic)
        const options: RoomConnectOptions | undefined =
          attempt % 2 === 1 ? { rtcConfig: { iceTransportPolicy: "relay" } } : undefined;
        try {
          await room.connect(credentials.current.url, credentials.current.token, options);
          if (!live(room)) {
            await room.disconnect();
            return;
          }
          joined = true;
          everConnected.current = true;
          poorSince.current = null;
          setPhase("connected");
          setOtherHere(room.remoteParticipants.size > 0);
          await applyMedia(room);
          return;
        } catch {
          roomRef.current = null;
          await room.disconnect().catch(() => undefined);
        }
      }
      if (!disposed) setPhase("failed");
    }

    setPhase((p) => (p === "failed" ? "connecting" : p));
    void joinRoom();
    return () => {
      disposed = true;
      stopped.current = true;
      const room = roomRef.current;
      roomRef.current = null;
      void room?.disconnect();
    };
    // getCredentials is stable for the life of the call; attemptKey restarts after "Try again"
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptKey, applyMedia]);

  // ---- Automatic voice fallback (FR-14) ----
  React.useEffect(() => {
    if (voiceOnlySession) return;
    const id = window.setInterval(() => {
      const since = poorSince.current;
      if (
        since !== null &&
        wantCamera.current &&
        Date.now() - since >= AUTO_VOICE_AFTER_MS &&
        Date.now() >= autoVoiceAllowedAt.current
      )
        goVoice(true);
    }, 1000);
    return () => window.clearInterval(id);
  }, [voiceOnlySession, goVoice]);

  const toggleMute = () => {
    wantMic.current = !wantMic.current;
    setMuted(!wantMic.current);
    void roomRef.current?.localParticipant.setMicrophoneEnabled(wantMic.current);
  };
  const cameraBackOn = () => {
    wantCamera.current = true;
    poorSince.current = null;
    autoVoiceAllowedAt.current = Date.now() + AUTO_VOICE_COOLDOWN_MS;
    setVoiceOnly(false);
    setAutoVoice(false);
    if (roomRef.current) void applyMedia(roomRef.current);
  };
  const toggleCamera = () => (voiceOnly ? cameraBackOn() : goVoice(false));

  const connected = phase === "connected";
  const showVideo = !voiceOnly && otherHere && otherVideo;
  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col bg-inverse"
      data-call-phase={phase}
      data-voice-only={voiceOnly}
      data-muted={muted}
    >
      <div ref={audioHolder} className="hidden" />
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        <video
          ref={remoteVideo}
          autoPlay
          playsInline
          className={showVideo ? "absolute inset-0 h-full w-full object-contain" : "hidden"}
        />
        {!showVideo && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center text-inverse-fg">
            <span className="flex h-28 w-28 animate-breathe items-center justify-center rounded-full bg-inverse-fg/10">
              {phase === "reconnecting" ? (
                <WifiOff className="h-12 w-12" aria-hidden />
              ) : (
                <AudioLines className="h-12 w-12" aria-hidden />
              )}
            </span>
            <p className="mt-5 text-xl font-semibold">{otherName}</p>
            {phase === "connecting" && <p className="mt-1 text-inverse-fg/70">{t("session.joining")}</p>}
          </div>
        )}
        <video
          ref={localVideo}
          autoPlay
          playsInline
          muted
          className={
            voiceOnly
              ? "hidden"
              : "absolute bottom-4 right-4 h-32 w-24 rounded-xl border-2 border-white/30 object-cover sm:h-40 sm:w-32"
          }
        />
      </div>
      <div className="absolute inset-x-4 top-4 mx-auto max-w-md space-y-2" aria-live="polite">
        {phase === "reconnecting" && <Alert tone="warning">{t("session.reconnecting")}</Alert>}
        {phase === "failed" && (
          <Alert tone="warning">
            <p>{everConnected.current ? t("session.callDropped") : t("session.connectFailed")}</p>
            <Button
              size="sm"
              variant="secondary"
              className="mt-2"
              onClick={() => setAttemptKey((k) => k + 1)}
            >
              {everConnected.current ? t("session.rejoin") : t("common.retry")}
            </Button>
          </Alert>
        )}
        {connected && mediaError && (
          <Alert tone="warning">
            <p>{t(`session.media.${mediaError}`)}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const camera = mediaError === "camBlocked" || mediaError === "camMissing";
                  setMediaError(null);
                  if (camera) cameraBackOn();
                  else if (roomRef.current) void applyMedia(roomRef.current);
                }}
              >
                {t("common.retry")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setMediaError(null)}>
                {t("common.close")}
              </Button>
            </div>
          </Alert>
        )}
        {connected && autoVoice && (
          <Alert tone="info">
            <p>{t("session.autoVoice")}</p>
            <Button size="sm" variant="secondary" className="mt-2" onClick={cameraBackOn}>
              {t("session.cameraOn")}
            </Button>
          </Alert>
        )}
        {connected && poor && !voiceOnly && (
          <Alert tone="warning">
            <p>{t("session.poorNetwork")}</p>
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => goVoice(false)}>
              {t("session.switchToVoice")}
            </Button>
          </Alert>
        )}
      </div>
      <div className="flex items-center justify-center gap-4 bg-inverse/90 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <CallButton
          label={muted ? t("session.unmute") : t("session.mute")}
          onClick={toggleMute}
          active={muted}
        >
          {muted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
        </CallButton>
        {!voiceOnlySession && (
          <CallButton
            label={voiceOnly ? t("session.cameraOn") : t("session.switchToVoice")}
            onClick={toggleCamera}
            active={voiceOnly}
          >
            {voiceOnly ? <VideoOff className="h-6 w-6" /> : <Video className="h-6 w-6" />}
          </CallButton>
        )}
        <Button
          variant="danger"
          size="icon"
          onClick={onHangUp}
          aria-label={t("session.end")}
          title={t("session.end")}
          className="h-16 w-16 rounded-full"
        >
          <PhoneOff className="h-7 w-7" aria-hidden />
        </Button>
      </div>
    </div>
  );
}

function CallButton({
  label,
  onClick,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
}) {
  // The shared icon button (SES-16), round and larger for the call bar
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={`h-14 w-14 rounded-full ${active ? "bg-inverse-fg text-inverse hover:bg-inverse-fg/90" : "bg-inverse-fg/15 text-inverse-fg hover:bg-inverse-fg/25"}`}
    >
      {children}
    </Button>
  );
}

type MediaProblem = "micBlocked" | "micMissing" | "camBlocked" | "camMissing";
/** The browser or the person said no, as opposed to no device being there. */
const blocked = (e: unknown) =>
  ["NotAllowedError", "SecurityError"].includes((e as { name?: string })?.name ?? "");
