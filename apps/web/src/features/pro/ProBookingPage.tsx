// One booking for the professional (PRO-02): when and what, the client's note, the actions, and the session
// tools (private notes, the client's shared documents, prescriptions). Open before, during and after the
// session, for every session type, so notes can be written for phone and in-person sessions too.
import { type BookingDto, TIMEZONE_ADDIS } from "@healconnect/shared";
import { Card, PageHeader, Skeleton } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { LoadError } from "../../components/Query";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { useSeo } from "../../lib/seo";
import { RescheduleDialog } from "../booking/RescheduleDialog";
import { ClientDocs, NotesEditor, PrescriptionTool } from "../session/SessionTools";
import { useProMe } from "./api";
import { ProBookingWhen, ProRowActions } from "./ProBookingsEarnings";
import { useProBookingActions } from "./useProBookingActions";
import * as React from "react";

export default function ProBookingPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const f = useFormat(TIMEZONE_ADDIS);
  const me = useProMe();
  const q = useQuery({
    queryKey: ["pro-bookings", "one", id],
    queryFn: () => api.get<BookingDto>(`/pro/bookings/${id}`),
    refetchInterval: 60_000,
  });
  const features = useQuery({
    queryKey: ["features"],
    queryFn: () => api.get<{ prescriptions: boolean }>("/features"),
    staleTime: Infinity,
  });
  const actions = useProBookingActions();
  const [moving, setMoving] = React.useState(false);
  const b = q.data;
  useSeo(b ? t("pro.bookingTitle", { name: b.client.displayName }) : t("pro.bookings"));

  const back = (
    <Link
      to="/pro/bookings"
      className="mb-3 inline-flex min-h-touch items-center gap-1 text-sm font-semibold text-teal"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {t("pro.backToBookings")}
    </Link>
  );
  if (q.isLoading) return <Skeleton className="h-60" />;
  if (!b)
    return (
      <div>
        {back}
        <LoadError headingLevel={1} onRetry={q.refetch} />
      </div>
    );

  const canPrescribe = !!features.data?.prescriptions && me.data?.professionalType === "PSYCHIATRIST";
  const started = new Date(b.startsAt).getTime() <= Date.now();
  const prescribable = ["CONFIRMED", "COMPLETED"].includes(b.status);

  return (
    <div className="space-y-6">
      <div>
        {back}
        <PageHeader
          title={t("pro.bookingTitle", { name: b.client.displayName })}
          description={t("common.addisTime")}
          className="mb-0"
        />
      </div>
      <Card className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <ProBookingWhen
            startsAt={b.startsAt}
            clientName={b.client.displayName}
            sessionType={b.sessionType}
            durationMinutes={b.durationMinutes}
          />
          <p className="text-sm text-ink-muted">
            {b.price > 0 ? f.money(b.price, b.currency) : t("common.free")}
            {b.isFollowUp && ` · ${t("booking.followUp")}`}
          </p>
          {b.clientNote && (
            <p className="mt-2 whitespace-pre-wrap rounded-lg bg-teal-soft px-3 py-2 text-sm text-ink">
              <span className="font-medium">{t("booking.note")}:</span> {b.clientNote}
            </p>
          )}
        </div>
        <ProRowActions
          b={{ ...b, clientName: b.client.displayName }}
          actions={actions}
          onMove={() => setMoving(true)}
        />
      </Card>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-navy">{t("session.notes")}</h2>
        <Card>
          {b.sessionId ? (
            <NotesEditor sessionId={b.sessionId} rows={10} />
          ) : (
            <p className="text-ink-muted">{t("pro.notesAfterAccept")}</p>
          )}
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-navy">{t("session.clientDocs")}</h2>
        <Card>
          <ClientDocs clientId={b.client.id} />
        </Card>
      </section>

      {canPrescribe && b.sessionId && prescribable && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-navy">{t("docs.prescriptions")}</h2>
          <Card>
            <PrescriptionTool sessionId={b.sessionId} started={started} />
          </Card>
        </section>
      )}

      {actions.dialog}
      {moving && (
        <RescheduleDialog
          b={b}
          endpoint={`/pro/bookings/${b.id}/reschedule`}
          title={t("pro.moveTitle")}
          description={t("pro.moveBody", { name: b.client.displayName })}
          successMessage={t("pro.moved")}
          timeZone={TIMEZONE_ADDIS}
          onClose={() => setMoving(false)}
          onMoved={() => {
            actions.refresh();
            void q.refetch();
          }}
        />
      )}
    </div>
  );
}
