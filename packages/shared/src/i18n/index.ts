// Translation resources for web, admin and mobile (FR-17). en = source language.
// Rule: no hard-coded UI text in apps. Add every new key to en, am and om.
import { am } from "./am";
import { en } from "./en";
import { om } from "./om";

export const resources = { en: { translation: en }, am: { translation: am }, om: { translation: om } } as const;
export type TranslationKeys = typeof en;
export { en, am, om };

/** Fallback lookup for server-side templates (notifications). */
export function translate(locale: string, key: string, vars: Record<string, string | number> = {}): string {
  const dict = (resources as Record<string, { translation: unknown }>)[locale]?.translation ?? en;
  const get = (d: unknown) =>
    key.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined), d);
  const raw = (get(dict) ?? get(en) ?? key) as string;
  return raw.replace(/\{\{(\w+)\}\}/g, (_, v: string) => String(vars[v] ?? ""));
}
