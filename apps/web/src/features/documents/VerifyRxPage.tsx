// Public prescription check (QR code on the PDF points here). No patient data is shown.
import { ApiError, TIMEZONE_ADDIS } from "@healconnect/shared";
import { Card, Spinner } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { api } from "../../lib/api";
import { LoadError } from "../../components/Query";
import { useFormat } from "../../lib/format";

interface Check {
  valid: boolean;
  status?: string;
  issuedAt?: string;
  doctorName?: string;
  licenseNumber?: string;
  items?: { medicine: string; dose: string; frequency: string; durationDays: number }[];
  cancelReason?: string | null;
}

export default function VerifyRxPage() {
  // Ethiopian prescriptions: dates in Addis Ababa time, wherever the pharmacist's device is set (SES-15)
  const f = useFormat(TIMEZONE_ADDIS);
  const { code } = useParams();
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ["verify-rx", code],
    queryFn: () => api.get<Check>(`/verify/prescriptions/${code}`),
    retry: false,
  });
  if (q.isLoading) return <Spinner label={t("common.loading")} className="py-24" />;
  if (q.isError && !(q.error instanceof ApiError && q.error.status === 404))
    return (
      <div className="hc-container-narrow py-12">
        <LoadError headingLevel={1} onRetry={q.refetch} />
      </div>
    );
  const d = q.data;
  return (
    <div className="hc-container flex justify-center py-12">
      <Card className="w-full max-w-md p-8">
        <h1 className="text-xl font-bold text-navy">{t("rx.verifyTitle")}</h1>
        {!d ? (
          <p className="mt-4 flex items-center gap-2 font-semibold text-danger">
            <XCircle className="h-6 w-6" aria-hidden />
            {t("rx.notFound")}
          </p>
        ) : (
          <>
            <p
              className={`mt-4 flex items-center gap-2 text-lg font-semibold ${d.valid ? "text-success" : "text-danger"}`}
            >
              {d.valid ? (
                <CheckCircle2 className="h-7 w-7" aria-hidden />
              ) : (
                <XCircle className="h-7 w-7" aria-hidden />
              )}
              {d.valid ? t("rx.valid") : t("rx.invalid")}
            </p>
            <dl className="mt-4 grid grid-cols-[130px_1fr] gap-y-2 text-sm">
              <dt className="text-ink-muted">{t("rx.prescriber")}</dt>
              <dd className="font-medium">{d.doctorName}</dd>
              <dt className="text-ink-muted">{t("rx.license")}</dt>
              <dd className="font-medium">{d.licenseNumber}</dd>
              <dt className="text-ink-muted">{t("rx.issuedOn")}</dt>
              <dd className="font-medium">{d.issuedAt ? f.date(d.issuedAt) : ""}</dd>
            </dl>
            <ul className="mt-4 space-y-1 rounded-lg bg-page p-3 text-sm">
              {d.items?.map((it, i) => (
                <li key={i}>
                  <span className="font-medium">{it.medicine}</span> · {it.dose} · {it.frequency} ·{" "}
                  {t("rx.daysCount", { count: it.durationDays })}
                </li>
              ))}
            </ul>
            {d.cancelReason && <p className="mt-3 text-sm text-danger">{d.cancelReason}</p>}
          </>
        )}
      </Card>
    </div>
  );
}
