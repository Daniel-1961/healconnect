import { type ProfessionalCardDto, canPrescribe, formatTime } from "@healconnect/shared";
import { type ProfessionalCardProps } from "@healconnect/ui";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

export function useCurrency(): "ETB" | "USD" {
  // Diaspora clients (outside Africa/Addis_Ababa) see USD first (FR-26). They can switch.
  try {
    const stored = localStorage.getItem("hc.currency");
    if (stored === "ETB" || stored === "USD") return stored;
  } catch {
    /* ignore */
  }
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return tz === "Africa/Addis_Ababa" ? "ETB" : "USD";
}

export function setCurrencyPref(c: "ETB" | "USD") {
  try {
    localStorage.setItem("hc.currency", c);
  } catch {
    /* ignore */
  }
}

export function useNextLabel() {
  const { t, i18n } = useTranslation();
  return (iso: string | null): string | null => {
    if (!iso) return null;
    const d = new Date(iso);
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const sameDay = d.toLocaleDateString("en-CA", { timeZone: tz }) === new Date().toLocaleDateString("en-CA", { timeZone: tz });
    const locale = i18n.language === "am" ? "am-ET" : i18n.language === "om" ? "om-ET" : "en-US";
    if (sameDay) return t("find.nextToday", { time: formatTime(d, tz, locale) });
    return t("find.nextOn", { date: d.toLocaleDateString(locale, { timeZone: tz, weekday: "short", month: "short", day: "numeric" }) + " " + formatTime(d, tz, locale) });
  };
}

export function useProCardProps() {
  const { t } = useTranslation();
  const nextLabel = useNextLabel();
  return (p: ProfessionalCardDto, currency: "ETB" | "USD"): ProfessionalCardProps => ({
    href: `/professionals/${p.slug}`,
    linkComponent: Link,
    name: p.fullName,
    title: p.title,
    typeLabel: t(`types.${p.type}`),
    canPrescribe: canPrescribe(p.type),
    prescribeLabel: t("common.canPrescribe"),
    photoUrl: p.photoUrl,
    city: p.city,
    verifiedLabel: t("common.verified"),
    specializations: p.specializations.map((s) => s.name),
    languages: p.languages.map((l) => t(`languages.${l}`)),
    sessionTypes: p.sessionTypes,
    sessionTypeLabels: t("sessionTypes", { returnObjects: true }) as Record<string, string>,
    rating: p.rating,
    ratingLabel: t("common.ratingLabel", { value: p.rating.toFixed(1) }),
    reviewCountLabel: t("common.reviews", { count: p.reviewCount }),
    price: currency === "USD" ? p.fromPriceUsd : p.fromPriceEtb,
    currency,
    fromLabel: t("common.from"),
    nextAvailableLabel: nextLabel(p.nextAvailableAt),
  });
}
