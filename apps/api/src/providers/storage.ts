// File storage for licenses, IDs, health documents, voice notes and prescription PDFs.
// Files are encrypted by the app (AES-256-GCM) before they leave the server, then stored locally (dev)
// or in S3/MinIO (with server-side encryption on top). Downloads go through short-lived signed links
// served by the API (/files/:token, 5 minutes), so the bucket stays fully private.
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { config } from "../config";
import { decryptBuffer, encryptBuffer } from "../lib/crypto";

export interface Storage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
  /** False when the file is gone, e.g. local disk wiped by a redeploy on a host without a persistent volume. */
  exists(key: string): Promise<boolean>;
}

class LocalStorage implements Storage {
  constructor(private root: string) {}
  private file(key: string) {
    const safe = key.replace(/[^a-zA-Z0-9/_.-]/g, "_").replace(/\.\./g, "_");
    return path.join(this.root, safe);
  }
  async put(key: string, data: Buffer) {
    const f = this.file(key);
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.writeFile(f, encryptBuffer(data));
  }
  async get(key: string) {
    return decryptBuffer(await fs.readFile(this.file(key)));
  }
  async delete(key: string) {
    await fs.rm(this.file(key), { force: true });
  }
  async exists(key: string) {
    return fs.access(this.file(key)).then(
      () => true,
      () => false,
    );
  }
}

class S3Storage implements Storage {
  private s3 = new S3Client({
    region: config.S3_REGION,
    endpoint: config.S3_ENDPOINT || undefined,
    forcePathStyle: !!config.S3_ENDPOINT,
    credentials: config.S3_ACCESS_KEY
      ? { accessKeyId: config.S3_ACCESS_KEY, secretAccessKey: config.S3_SECRET_KEY }
      : undefined,
  });
  async put(key: string, data: Buffer) {
    await this.s3.send(
      new PutObjectCommand({
        Bucket: config.S3_BUCKET,
        Key: key,
        Body: encryptBuffer(data),
        ContentType: "application/octet-stream",
        ServerSideEncryption: config.S3_ENDPOINT ? undefined : "AES256",
      }),
    );
  }
  async get(key: string) {
    const out = await this.s3.send(new GetObjectCommand({ Bucket: config.S3_BUCKET, Key: key }));
    const bytes = await out.Body!.transformToByteArray();
    return decryptBuffer(Buffer.from(bytes));
  }
  async delete(key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: config.S3_BUCKET, Key: key }));
  }
  async exists(key: string) {
    try {
      await this.s3.send(new HeadObjectCommand({ Bucket: config.S3_BUCKET, Key: key }));
      return true;
    } catch (err) {
      const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      if (status === 404) return false;
      throw err;
    }
  }
}

let instance: Storage | null = null;
export function getStorage(): Storage {
  if (!instance) {
    instance =
      config.STORAGE_DRIVER === "s3"
        ? new S3Storage()
        : new LocalStorage(
            path.resolve(process.cwd(), config.NODE_ENV === "test" ? ".test-uploads" : "uploads-dev"),
          );
  }
  return instance;
}

export const newStorageKey = (prefix: string) =>
  `${prefix}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}`;

// ---------- Signed download links (5 minutes) ----------
export const SIGNED_URL_TTL_SECONDS = 5 * 60;

export function signFileToken(
  key: string,
  fileName: string,
  mimeType: string,
  ttl = SIGNED_URL_TTL_SECONDS,
): string {
  const payload = Buffer.from(
    JSON.stringify({ k: key, n: fileName, m: mimeType, e: Math.floor(Date.now() / 1000) + ttl }),
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", config.JWT_ACCESS_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyFileToken(token: string): { key: string; fileName: string; mimeType: string } | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = crypto.createHmac("sha256", config.JWT_ACCESS_SECRET).update(payload).digest("base64url");
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)))
    return null;
  const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as {
    k: string;
    n: string;
    m: string;
    e: number;
  };
  if (data.e < Math.floor(Date.now() / 1000)) return null;
  return { key: data.k, fileName: data.n, mimeType: data.m };
}

export function signedFileUrl(key: string, fileName: string, mimeType: string): string {
  return `${config.API_URL}/files/${signFileToken(key, fileName, mimeType)}`;
}
