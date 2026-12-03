# HealConnect mobile (Prompt 21)

React Native + Expo (SDK 58) app for clients and professionals. Android first, then iOS.
It reuses `packages/shared`: types, API client, Zod schemas, translations (en/am/om) and Ethiopian dates.

## Run

```bash
pnpm install                       # from the repo root
cd apps/mobile
EXPO_PUBLIC_API_URL=http://<your-lan-ip>:4000 npx expo run:android   # development build (needed for LiveKit)
```

`npx expo start` with Expo Go works for everything except video and voice sessions: LiveKit needs native code,
so use a development build (`expo run:android` or EAS Build).

Discreet build (neutral name "Calm Notes" on the home screen): `HC_DISCREET=1 npx expo prebuild`.

## What is in the app

- Language first, phone (OTP) or email login. Staff accounts are sent to the admin website.
- Client: find professionals, profile, booking with Addis time and Ethiopian date, payment in a secure
  in-app browser (the API verifies the payment, the redirect is never trusted), my bookings, join sessions,
  documents (upload, share per professional), prescriptions.
- Professional mode after login with a professional account: today's sessions, accept/decline, start session,
  private notes during the session, earnings and payouts.
- Sessions: LiveKit video/voice, Socket.IO chat. Screenshots are blocked on the session screen
  (`expo-screen-capture`: FLAG_SECURE on Android).
- Crisis button on every client screen, with an offline fallback (991, 907).
- App lock: PIN (salted hash in the keystore) and optional fingerprint/face, locks after 1 minute in the
  background, waits longer after 5 wrong PINs.
- Push notifications with Expo. Texts come from the server and are always discreet.
- Refresh token in `expo-secure-store` (device keystore), access token in memory only.

## Checked here

- `pnpm typecheck` and `pnpm test` (lock rules).
- `pnpm bundle:android` builds the Hermes bundle (about 5.5 MB JS + 4 fonts).

## Not checked here (needs a device or emulator)

- Running on a phone, LiveKit calls, push delivery, biometrics. Please test on a low-cost Android phone on 3G.
- `@livekit/react-native` must match React Native 0.88 at build time; update it if the native build complains.
