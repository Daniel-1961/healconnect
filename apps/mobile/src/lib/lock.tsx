// App lock with PIN or biometrics (Prompt 21). The PIN is stored only as a salted hash in the device keystore.
import * as Crypto from "expo-crypto";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import * as React from "react";
import { AppState } from "react-native";
import { lockoutMs, shouldLock } from "./lock-logic";

const PIN_KEY = "hc.pin";
const BIO_KEY = "hc.bio";

async function hash(pin: string, salt: string) {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);
}

interface LockState {
  enabled: boolean;
  locked: boolean;
  biometrics: boolean;
  canUseBiometrics: boolean;
  setPin: (pin: string) => Promise<void>;
  removePin: () => Promise<void>;
  setBiometrics: (on: boolean) => Promise<void>;
  unlockWithPin: (pin: string) => Promise<{ ok: boolean; waitMs: number }>;
  unlockWithBiometrics: () => Promise<boolean>;
}

const Ctx = React.createContext<LockState | null>(null);

export function LockProvider({ children }: { children: React.ReactNode }) {
  const [enabled, setEnabled] = React.useState(false);
  const [locked, setLocked] = React.useState(false);
  const [biometrics, setBio] = React.useState(false);
  const [canUseBiometrics, setCanBio] = React.useState(false);
  const failed = React.useRef(0);
  const blockedUntil = React.useRef(0);
  const backgroundedAt = React.useRef<number | null>(null);

  React.useEffect(() => {
    void (async () => {
      const stored = await SecureStore.getItemAsync(PIN_KEY);
      setEnabled(!!stored);
      setLocked(!!stored); // locked on cold start
      setBio((await SecureStore.getItemAsync(BIO_KEY)) === "1");
      setCanBio(
        (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync()),
      );
    })();
  }, []);

  React.useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background" || s === "inactive") backgroundedAt.current ??= Date.now();
      if (s === "active") {
        if (shouldLock(enabled, backgroundedAt.current, Date.now())) setLocked(true);
        backgroundedAt.current = null;
      }
    });
    return () => sub.remove();
  }, [enabled]);

  const value = React.useMemo<LockState>(
    () => ({
      enabled,
      locked,
      biometrics,
      canUseBiometrics,
      setPin: async (pin) => {
        const salt = Crypto.randomUUID();
        await SecureStore.setItemAsync(PIN_KEY, `${salt}$${await hash(pin, salt)}`, {
          keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
        setEnabled(true);
      },
      removePin: async () => {
        await SecureStore.deleteItemAsync(PIN_KEY);
        await SecureStore.deleteItemAsync(BIO_KEY);
        setEnabled(false);
        setBio(false);
      },
      setBiometrics: async (on) => {
        await SecureStore.setItemAsync(BIO_KEY, on ? "1" : "0");
        setBio(on);
      },
      unlockWithPin: async (pin) => {
        const now = Date.now();
        if (now < blockedUntil.current) return { ok: false, waitMs: blockedUntil.current - now };
        const stored = await SecureStore.getItemAsync(PIN_KEY);
        const [salt, h] = (stored ?? "").split("$");
        if (salt && h && (await hash(pin, salt)) === h) {
          failed.current = 0;
          setLocked(false);
          return { ok: true, waitMs: 0 };
        }
        failed.current += 1;
        const wait = lockoutMs(failed.current);
        blockedUntil.current = now + wait;
        return { ok: false, waitMs: wait };
      },
      unlockWithBiometrics: async () => {
        const r = await LocalAuthentication.authenticateAsync({
          disableDeviceFallback: true,
          cancelLabel: "PIN",
        });
        if (r.success) setLocked(false);
        return r.success;
      },
    }),
    [enabled, locked, biometrics, canUseBiometrics],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useLock = () => React.useContext(Ctx)!;
