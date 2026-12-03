// Pure rules for the app lock (Prompt 21), kept separate so they can be unit tested.

/** Lock again when the app comes back after this long in the background. */
export const LOCK_AFTER_MS = 60_000;

export function shouldLock(enabled: boolean, backgroundedAt: number | null, now: number): boolean {
  if (!enabled || backgroundedAt === null) return false;
  return now - backgroundedAt >= LOCK_AFTER_MS;
}

/** PIN: 4 to 6 digits, not all the same digit, not a simple run like 1234. */
export function isAcceptablePin(pin: string): boolean {
  if (!/^\d{4,6}$/.test(pin)) return false;
  if (/^(\d)\1+$/.test(pin)) return false;
  const digits = pin.split("").map(Number);
  const up = digits.every((d, i) => i === 0 || d === (digits[i - 1]! + 1) % 10);
  const down = digits.every((d, i) => i === 0 || d === (digits[i - 1]! + 9) % 10);
  return !up && !down;
}

/** After 5 wrong PINs the user must wait, doubling each time (30s, 60s, ...), up to 15 minutes. */
export function lockoutMs(failedAttempts: number): number {
  if (failedAttempts < 5) return 0;
  return Math.min(30_000 * 2 ** (failedAttempts - 5), 15 * 60_000);
}
