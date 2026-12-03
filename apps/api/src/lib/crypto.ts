// Field-level encryption at rest (SRS 6 security): session notes, chat, documents, prescriptions.
// AES-256-GCM. Stored format: "v1:<iv b64>:<tag b64>:<ciphertext b64>".
import crypto from "node:crypto";
import { config, isProd } from "../config";

function getKey(): Buffer {
  if (config.DATA_ENCRYPTION_KEY) {
    const key = Buffer.from(config.DATA_ENCRYPTION_KEY, "base64");
    if (key.length !== 32) throw new Error("DATA_ENCRYPTION_KEY must be 32 bytes (base64)");
    return key;
  }
  if (isProd) throw new Error("DATA_ENCRYPTION_KEY is required in production");
  // Dev/test only: derived key so the app runs without setup.
  return crypto.createHash("sha256").update("healconnect-dev-only-key").digest();
}

const KEY = getKey();

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v1:${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${enc.toString("base64")}`;
}

export function decrypt(stored: string): string {
  const [v, iv, tag, data] = stored.split(":");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unknown encrypted format");
  const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
}

/** Optional free text that may hold health details: encrypt when present (Prompt 24). */
export const encryptText = (plain: string | null | undefined): string | null =>
  plain ? encrypt(plain) : null;

/** Reads text written by encryptText. Rows saved before encryption was added are returned as they are. */
export function decryptText(stored: string | null | undefined): string | null {
  if (!stored) return null;
  return stored.startsWith("v1:") ? decrypt(stored) : stored;
}

export function encryptBuffer(buf: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const enc = Buffer.concat([cipher.update(buf), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]);
}

export function decryptBuffer(buf: Buffer): Buffer {
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]);
}

export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");

/** Constant-time compare for webhook signatures. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}
