import { type ProfessionalCardDto, canPrescribe } from "@healconnect/shared";
import { type ProfessionalCardProps } from "@healconnect/ui";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { assetUrl } from "../../lib/api";
import { isAbroad, useFormat } from "../../lib/format";

export function useCurrency(): "ETB" | "USD" {
  // Diaspora clients (outside Africa/Addis_Ababa) see USD first (FR-26). They can switch.
  try {
    const stored = localStorage.getItem("hc.currency");
    if (stored === "ETB" || stored === "USD") return stored;
  } catch {
    /* ignore */
  }
  return isAbroad() ? "USD" : "ETB";
}

export function setCurrencyPref(c: "ETB" | "USD") {
  try {
    localStorage.setItem("hc.currency", c);
  } catch {
    /* ignore */
  }
}

export function useNextLabel() {
  const { t } = useTranslation();
  const f = useFormat();
  return (iso: string | null): string | null => {
    if (!iso) return null;
    if (f.isToday(iso)) return t("find.nextToday", { time: f.time(iso) });
    return t("find.nextOn", { date: f.dayTime(iso) });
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
    photoUrl: assetUrl(p.photoUrl),
    verified: p.verified,
    verifiedLabel: t("common.verified"),
    specializations: p.specializations.map((s) => s.name),
    specializationsLabel: t("find.specialization"),
    city: p.city,
    languages: p.languages.map((l) => t(`languages.${l}`, { defaultValue: l })),
    sessionTypes: p.sessionTypes.map((st) => ({
      type: st,
      label: t(`sessionTypes.${st}`),
    })),
    sessionTypesLabel: t("find.sessionType"),
    rating: p.rating,
    reviewCount: p.reviewCount,
    ratingLabel: t("common.ratingLabel", { value: p.rating.toFixed(1) }),
    reviewCountLabel: t("common.reviews", { count: p.reviewCount }),
    price: currency === "USD" ? p.fromPriceUsd : p.fromPriceEtb,
    currency,
    fromLabel: t("common.from"),
    nextAvailableLabel: nextLabel(p.nextAvailableAt),
  });
}
