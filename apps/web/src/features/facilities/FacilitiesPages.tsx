// Partner hospitals and clinics (FR-23): list and detail pages, light and fast.
import type { FacilityCardDto, FacilityDto, OpdHoursDto } from "@healconnect/shared";
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  ProfessionalCard,
  Skeleton,
} from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import { Building2, Clock, Globe2, MapPin, Phone, Video } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useSeo } from "../../lib/seo";
import { useCurrency, useProCardProps } from "../discovery/useProCard";

const weekdayName = (d: number, lng: string) =>
  new Date(Date.UTC(2024, 0, 7 + d)).toLocaleDateString(
    lng === "am" ? "am-ET" : lng === "om" ? "om-ET" : "en-US",
    { weekday: "long", timeZone: "UTC" },
  );

function FacilityCard({ f }: { f: FacilityCardDto }) {
  const { t } = useTranslation();
  return (
    <Link
      to={`/facilities/${f.slug}`}
      className="block rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"
    >
      <Card className="flex h-full gap-4 transition hover:border-teal">
        {f.logoUrl ? (
          <img
            src={f.logoUrl}
            alt=""
            className="h-14 w-14 shrink-0 rounded-lg object-contain"
            loading="lazy"
            width={56}
            height={56}
          />
        ) : (
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-teal-soft text-teal">
            <Building2 className="h-7 w-7" aria-hidden />
          </div>
        )}
        <div className="min-w-0 space-y-1">
          <p className="font-semibold text-navy">{f.name}</p>
          <p className="flex items-center gap-1 text-sm text-ink-muted">
            <MapPin className="h-4 w-4" aria-hidden />
            {f.city}
          </p>
          <p className="text-sm text-ink-muted">{t("facility.staffCount", { count: f.staffCount })}</p>
          <div className="flex flex-wrap gap-1">
            {f.offersVideoFollowUp && (
              <Badge tone="teal" icon={Video}>
                {t("facility.videoFollowUp")}
              </Badge>
            )}
            {f.services.slice(0, 3).map((s) => (
              <Badge key={s}>{s}</Badge>
            ))}
          </div>
        </div>
      </Card>
    </Link>
  );
}

export function FacilitiesPage() {
  const { t } = useTranslation();
  useSeo(t("facility.title"), t("facility.subtitle"));
  const q = useQuery({ queryKey: ["facilities"], queryFn: () => api.get<FacilityCardDto[]>("/facilities") });
  const local = q.data?.filter((f) => !f.isInternational) ?? [];
  const intl = q.data?.filter((f) => f.isInternational) ?? [];
  return (
    <div className="hc-container py-8">
      <h1 className="text-2xl font-bold text-navy sm:text-3xl">{t("facility.title")}</h1>
      <p className="mt-2 max-w-2xl text-ink-muted">{t("facility.subtitle")}</p>
      {q.isError ? (
        <ErrorState
          title={t("common.errorTitle")}
          retryLabel={t("common.retry")}
          onRetry={() => void q.refetch()}
        />
      ) : q.isLoading ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      ) : q.data!.length === 0 ? (
        <EmptyState title={t("facility.none")} />
      ) : (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {local.map((f) => (
              <FacilityCard key={f.id} f={f} />
            ))}
          </div>
          {intl.length > 0 && (
            <section className="mt-10">
              <h2 className="flex items-center gap-2 text-xl font-semibold text-navy">
                <Globe2 className="h-5 w-5 text-teal" aria-hidden />
                {t("facility.international")}
              </h2>
              <p className="mt-1 text-ink-muted">{t("facility.intlHint")}</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {intl.map((f) => (
                  <FacilityCard key={f.id} f={f} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function OpdList({ opd, lng }: { opd: OpdHoursDto[]; lng: string }) {
  return (
    <ul className="mt-2 space-y-0.5 text-sm text-ink-muted">
      {opd.map((o, i) => (
        <li key={i}>
          {weekdayName(o.weekday, lng)} · {o.startTime}–{o.endTime}
        </li>
      ))}
    </ul>
  );
}

export function FacilityPage() {
  const { slug } = useParams();
  const { t, i18n } = useTranslation();
  const toCard = useProCardProps();
  const currency = useCurrency();
  const q = useQuery({
    queryKey: ["facility", slug, i18n.language],
    queryFn: () => api.get<FacilityDto>(`/facilities/${slug}`),
  });
  const f = q.data;
  useSeo(f?.name ?? t("facility.title"), f ? `${f.name}, ${f.city}` : undefined);
  if (q.isError)
    return (
      <ErrorState
        title={t("common.errorTitle")}
        retryLabel={t("common.retry")}
        onRetry={() => void q.refetch()}
      />
    );
  if (!f)
    return (
      <div className="hc-container space-y-4 py-8">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-40" />
      </div>
    );
  const mapUrl =
    f.latitude != null && f.longitude != null
      ? `https://www.openstreetmap.org/?mlat=${f.latitude}&mlon=${f.longitude}#map=16/${f.latitude}/${f.longitude}`
      : `https://www.openstreetmap.org/search?query=${encodeURIComponent(`${f.address}, ${f.city}`)}`;
  const bookingType = f.isInternational ? "" : "&type=IN_PERSON";
  return (
    <div className="hc-container py-8">
      <div className="flex items-start gap-4">
        {f.logoUrl ? (
          <img
            src={f.logoUrl}
            alt=""
            className="h-16 w-16 rounded-lg object-contain"
            width={64}
            height={64}
          />
        ) : (
          <Avatar name={f.name} size={64} />
        )}
        <div>
          <h1 className="text-2xl font-bold text-navy sm:text-3xl">{f.name}</h1>
          <p className="mt-1 flex items-center gap-1 text-ink-muted">
            <MapPin className="h-4 w-4" aria-hidden />
            {f.city}
          </p>
          <div className="mt-2 flex flex-wrap gap-1">
            {f.isInternational && (
              <Badge tone="navy" icon={Globe2}>
                {t("facility.international")}
              </Badge>
            )}
            {f.offersVideoFollowUp && (
              <Badge tone="teal" icon={Video}>
                {t("facility.videoFollowUp")}
              </Badge>
            )}
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
        <section>
          <h2 className="text-xl font-semibold text-navy">{t("facility.staff")}</h2>
          {f.isInternational && <p className="mt-1 text-ink-muted">{t("facility.intlHint")}</p>}
          {f.staff.length === 0 ? (
            <p className="mt-3 text-ink-muted">{t("facility.noStaff")}</p>
          ) : (
            <div className="mt-3 space-y-4">
              {f.staff.map((p) => {
                const opd = f.opd.filter((o) => o.professionalId === p.id);
                return (
                  <div key={p.id}>
                    <ProfessionalCard {...toCard(p, f.isInternational ? "USD" : currency)} />
                    <div className="mt-2 flex flex-wrap items-start justify-between gap-2 px-1">
                      {opd.length > 0 ? (
                        <div>
                          <p className="text-sm font-medium text-ink">{t("facility.opd")}</p>
                          <OpdList opd={opd} lng={i18n.language} />
                        </div>
                      ) : (
                        <span />
                      )}
                      <Button asChild size="sm">
                        <Link to={`/book/${p.slug}?facility=${f.id}${bookingType}`}>
                          {f.isInternational ? t("facility.askSecondOpinion") : t("facility.bookHere")}
                        </Link>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <aside className="space-y-4">
          <Card className="space-y-3">
            <div>
              <p className="text-sm font-medium text-ink-muted">{t("facility.address")}</p>
              <p className="text-ink">{f.address}</p>
              <a
                href={mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex min-h-touch items-center gap-1 text-teal underline-offset-2 hover:underline"
              >
                <MapPin className="h-4 w-4" aria-hidden />
                {t("facility.openMap")}
              </a>
            </div>
            <div>
              <p className="text-sm font-medium text-ink-muted">{t("facility.phone")}</p>
              <a
                href={`tel:${f.phone.replace(/\s/g, "")}`}
                className="inline-flex min-h-touch items-center gap-1 text-ink"
              >
                <Phone className="h-4 w-4 text-teal" aria-hidden />
                {f.phone}
              </a>
            </div>
          </Card>
          {f.openingHours && Object.keys(f.openingHours).length > 0 && (
            <Card>
              <p className="flex items-center gap-2 font-medium text-navy">
                <Clock className="h-4 w-4 text-teal" aria-hidden />
                {t("facility.hours")}
              </p>
              <dl className="mt-2 space-y-1 text-sm">
                {Object.entries(f.openingHours).map(([day, hours]) => (
                  <div key={day} className="flex justify-between gap-2">
                    <dt className="text-ink-muted">{day}</dt>
                    <dd className="text-ink">{hours}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}
          {f.services.length > 0 && (
            <Card>
              <p className="font-medium text-navy">{t("facility.services")}</p>
              <ul className="mt-2 flex flex-wrap gap-1">
                {f.services.map((s) => (
                  <li key={s}>
                    <Badge>{s}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
