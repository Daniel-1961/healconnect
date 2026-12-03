// Shared upload pipeline: size limit -> magic-byte type check -> virus scan -> encrypt -> store.
import multer from "multer";
import { badRequest } from "../../lib/errors";
import { MAX_UPLOAD_BYTES, scanner, sniffMime } from "../../providers/scanner";
import { getStorage, newStorageKey } from "../../providers/storage";

export const uploadSingle = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
}).single("file");

export async function storeUpload(file: Express.Multer.File | undefined, prefix: string, allowed?: string[]) {
  if (!file) throw badRequest("Please choose a file", "NO_FILE");
  const mime = sniffMime(file.buffer);
  if (!mime || (allowed && !allowed.includes(mime))) throw badRequest("Please upload a PDF or a photo (JPG, PNG)", "BAD_FILE_TYPE");
  if ((await scanner.scan(file.buffer)) === "INFECTED") throw badRequest("This file was blocked by our virus check", "FILE_INFECTED");
  const key = newStorageKey(prefix);
  await getStorage().put(key, file.buffer);
  const safeName = file.originalname.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120) || "file";
  return { storageKey: key, mimeType: mime, sizeBytes: file.size, fileName: safeName };
}
