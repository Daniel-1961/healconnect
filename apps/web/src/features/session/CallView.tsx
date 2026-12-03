// Video/voice call with LiveKit (loaded only on this screen to keep other pages light).
// Adaptive quality, auto-suggest voice-only on a poor network, big simple controls (FR-14, Prompt 9).
import { Alert, Button } from "@healconnect/ui";
import { Mic, MicOff, PhoneOff, Video, VideoOff, AudioLines } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import type { Room, RemoteTrack } from "livekit-client";

export function CallView({ url, token, voiceOnly: initialVoice, otherName, onLeave }: { url: string; token: string; voiceOnly: boolean; otherName: string; onLeave: () => void }) {
  const { t } = useTranslation();
  const roomRef = React.useRef<Room | null>(null);
  const remoteVideo = React.useRef<HTMLVideoElement>(null);
  const localVideo = React.useRef<HTMLVideoElement>(null);
  const audioHolder = React.useRef<HTMLDivElement>(null);
  const [muted, setMuted] = React.useState(false);
  const [voiceOnly, setVoiceOnly] = React.useState(initialVoice);
  const [poor, setPoor] = React.useState(false);
  const [connected, setConnected] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [otherHere, setOtherHere] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      const lk = await import("livekit-client");
      const room = new lk.Room({
        adaptiveStream: true, // only download the video size that is shown
        dynacast: true, // pause video layers nobody watches
        videoCaptureDefaults: { resolution: lk.VideoPresets.h360.resolution },
        publishDefaults: { simulcast: true, videoCodec: "vp8" },
      });
      roomRef.current = room;
      room
        .on(lk.RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
          if (track.kind === lk.Track.Kind.Video && remoteVideo.current) track.attach(remoteVideo.current);
          if (track.kind === lk.Track.Kind.Audio && audioHolder.current) audioHolder.current.appendChild(track.attach());
        })
        .on(lk.RoomEvent.ParticipantConnected, () => setOtherHere(true))
        .on(lk.RoomEvent.ParticipantDisconnected, () => setOtherHere(room.remoteParticipants.size > 0))
        .on(lk.RoomEvent.ConnectionQualityChanged, (quality, participant) => {
          if (participant.isLocal) setPoor(quality === lk.ConnectionQuality.Poor || quality === lk.ConnectionQuality.Lost);
        })
        .on(lk.RoomEvent.Disconnected, () => setConnected(false));
      try {
        await room.connect(url, token);
        if (cancelled) return room.disconnect();
        setConnected(true);
        setOtherHere(room.remoteParticipants.size > 0);
        await room.localParticipant.setMicrophoneEnabled(true);
        if (!initialVoice) {
          await room.localParticipant.setCameraEnabled(true);
          const pub = room.localParticipant.getTrackPublication(lk.Track.Source.Camera);
          if (pub?.track && localVideo.current) pub.track.attach(localVideo.current);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      void roomRef.current?.disconnect();
    };
  }, [url, token, initialVoice]);

  const toggleMute = async () => {
    await roomRef.current?.localParticipant.setMicrophoneEnabled(muted);
    setMuted(!muted);
  };
  const switchToVoice = async () => {
    const room = roomRef.current;
    if (!room) return;
    await room.localParticipant.setCameraEnabled(false);
    // Stop downloading the other person's video to save data
    room.remoteParticipants.forEach((p) => p.videoTrackPublications.forEach((pub) => pub.setSubscribed(false)));
    setVoiceOnly(true);
    setPoor(false);
  };
  const toggleCamera = async () => {
    const room = roomRef.current;
    if (!room) return;
    if (voiceOnly) {
      room.remoteParticipants.forEach((p) => p.videoTrackPublications.forEach((pub) => pub.setSubscribed(true)));
      await room.localParticipant.setCameraEnabled(true);
      setVoiceOnly(false);
    } else await switchToVoice();
  };

  return (
    <div className="relative flex flex-1 flex-col bg-navy">
      <div ref={audioHolder} className="hidden" />
      <div className="relative flex flex-1 items-center justify-center overflow-hidden">
        {!voiceOnly && <video ref={remoteVideo} autoPlay playsInline className="h-full w-full object-contain" />}
        {(voiceOnly || !otherHere) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center text-white">
            <span className="flex h-28 w-28 animate-breathe items-center justify-center rounded-full bg-white/10">
              <AudioLines className="h-12 w-12" aria-hidden />
            </span>
            <p className="mt-5 text-xl font-semibold">{otherName}</p>
            {!connected && !failed && <p className="mt-1 text-white/70">{t("session.joining")}</p>}
          </div>
        )}
        {!voiceOnly && <video ref={localVideo} autoPlay playsInline muted className="absolute bottom-4 right-4 h-32 w-24 rounded-xl border-2 border-white/30 object-cover sm:h-40 sm:w-32" />}
      </div>
      {(poor || failed) && (
        <div className="absolute inset-x-4 top-4 mx-auto max-w-md">
          <Alert tone="warning">
            <p>{failed ? t("session.connectFailed") : t("session.poorNetwork")}</p>
            {!voiceOnly && (
              <Button size="sm" variant="secondary" className="mt-2" onClick={switchToVoice}>
                {t("session.switchToVoice")}
              </Button>
            )}
          </Alert>
        </div>
      )}
      <div className="flex items-center justify-center gap-4 bg-navy/90 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <CallButton label={muted ? t("session.unmute") : t("session.mute")} onClick={toggleMute} active={muted}>
          {muted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
        </CallButton>
        {!initialVoice && (
          <CallButton label={voiceOnly ? t("session.cameraOn") : t("session.switchToVoice")} onClick={toggleCamera} active={voiceOnly}>
            {voiceOnly ? <VideoOff className="h-6 w-6" /> : <Video className="h-6 w-6" />}
          </CallButton>
        )}
        <button type="button" onClick={onLeave} aria-label={t("session.end")} className="flex h-16 w-16 items-center justify-center rounded-full bg-danger text-white hover:bg-danger/90">
          <PhoneOff className="h-7 w-7" />
        </button>
      </div>
    </div>
  );
}

function CallButton({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={`flex h-14 w-14 items-center justify-center rounded-full ${active ? "bg-white text-navy" : "bg-white/15 text-white hover:bg-white/25"}`}
    >
      {children}
    </button>
  );
}
