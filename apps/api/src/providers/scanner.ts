// Upload safety (Prompt 15, 24): type check by magic bytes + virus scan interface.
// Dev uses a basic scanner (EICAR test signature). Production: plug in ClamAV (clamd) here.
export type ScanResult = "CLEAN" | "INFECTED";

export interface VirusScanner {
  scan(data: Buffer): Promise<ScanResult>;
}

class BasicScanner implements VirusScanner {
  async scan(data: Buffer): Promise<ScanResult> {
    // EICAR standard antivirus test string, so the flow can be tested end to end.
    return data.includes(Buffer.from("EICAR-STANDARD-ANTIVIRUS-TEST-FILE")) ? "INFECTED" : "CLEAN";
  }
}

export const scanner: VirusScanner = new BasicScanner();

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_MIME = ["application/pdf", "image/jpeg", "image/png", "image/webp", "audio/webm", "audio/ogg", "audio/mp4"] as const;

/** Detect the real type from the first bytes; never trust the browser's mimetype. */
export function sniffMime(buf: Buffer): (typeof ALLOWED_MIME)[number] | null {
  if (buf.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return "image/webp";
  // Voice messages (FR-14)
  if (buf.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return "audio/webm";
  if (buf.subarray(0, 4).toString() === "OggS") return "audio/ogg";
  if (buf.subarray(4, 8).toString() === "ftyp") return "audio/mp4";
  return null;
}
