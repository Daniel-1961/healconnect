import type { Request } from "express";

export type Locale = "en" | "am" | "om";

/** UI locale from Accept-Language (the web/mobile client sends the chosen language). */
export function localeOf(req: Request): Locale {
  const h = (req.headers["accept-language"] ?? "").toString().toLowerCase();
  if (h.startsWith("am")) return "am";
  if (h.startsWith("om")) return "om";
  return "en";
}
