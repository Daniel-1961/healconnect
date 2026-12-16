// One booking for the professional (PRO-02): when and what, the client's note, the actions, and the session
// tools (private notes, the client's shared documents, prescriptions). Open before, during and after the
// session, for every session type, so notes can be written for phone and in-person sessions too.
import { type BookingDto, TIMEZONE_ADDIS } from "@healconnect/shared";
import { Skeleton } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, FileText, NotebookPen, Pill } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { LoadError } from "../../components/Query";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { useSeo } from "../../lib/seo";
import { RescheduleDialog } from "../booking/RescheduleDialog";
import { ClientDocs, NotesEditor, PrescriptionTool } from "../session/SessionTools";
import { useProMe } from "./api";
import { ProHeaderBar, ProPanel } from "./ProLayout";
import { ProBookingWhen, ProRowActions } from "./ProBookingsEarnings";
import { CareNextSteps } from "./ProCarePages";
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
        <ProHeaderBar
          title={t("pro.bookingTitle", { name: b.client.displayName })}
          description={t("common.addisTime")}
        />
      </div>

      <div className="flex flex-col gap-4 border border-line bg-surface p-5 shadow-soft sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <ProBookingWhen
            startsAt={b.startsAt}
            clientName={b.client.displayName}
            sessionType={b.sessionType}
            durationMinutes={b.durationMinutes}
          />
          <p className="text-sm font-medium text-ink-muted">
            {b.price > 0 ? f.money(b.price, b.currency) : t("common.free")}
            {b.isFollowUp && ` · ${t("booking.followUp")}`}
          </p>
          {b.clientNote && (
            <p className="mt-2 whitespace-pre-wrap border-l-2 border-l-teal bg-teal-soft/60 px-3 py-2 text-sm text-ink">
              <span className="font-medium">{t("booking.note")}:</span> {b.clientNote}
            </p>
          )}
        </div>
        <ProRowActions
          b={{ ...b, clientName: b.client.displayName }}
          actions={actions}
          onMove={() => setMoving(true)}
        />
      </div>

      {b.status === "COMPLETED" && <CareNextSteps booking={b} />}

      <div className="grid items-start gap-6 xl:grid-cols-[1.3fr_1fr]">
        <ProPanel title={t("session.notes")} icon={NotebookPen}>
          {b.sessionId ? (
            <NotesEditor sessionId={b.sessionId} rows={10} />
          ) : (
            <p className="text-sm text-ink-muted">{t("pro.notesAfterAccept")}</p>
          )}
        </ProPanel>

        <div className="space-y-6">
          <ProPanel title={t("session.clientDocs")} icon={FileText}>
            <ClientDocs clientId={b.client.id} />
          </ProPanel>

          {canPrescribe && b.sessionId && prescribable && (
            <ProPanel title={t("docs.prescriptions")} icon={Pill}>
              <PrescriptionTool sessionId={b.sessionId} started={started} />
            </ProPanel>
          )}
        </div>
      </div>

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
