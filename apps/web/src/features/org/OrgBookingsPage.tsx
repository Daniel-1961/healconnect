// Stage O5: the organization's bookings for the owner and managers. "To assign" comes first: a member is held
// for each paid booking, and the staff confirm them or give the session to another free member before the
// deadline. Staff see the kind of session, its time and the client's language; never who the client is.
import type { OrgBookingDto, OrgCandidateDto } from "@healconnect/shared";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  Skeleton,
  StatusBadge,
  Textarea,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, CalendarClock, Clock, History, Languages, UserCheck } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { LoadError } from "../../components/Query";
import { api, assetUrl } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { ProHeaderBar, ProPanel } from "../pro/ProLayout";
import { useOrgBookings } from "./api";

const memberName = (m: OrgBookingDto["member"] | OrgCandidateDto) =>
  [m.title, m.fullName].filter(Boolean).join(" ");

export default function OrgBookingsPage() {
  const { t } = useTranslation();
  useSeo(t("orgBookings.title"));
  const [scope, setScope] = React.useState<"upcoming" | "past">("upcoming");
  const q = useOrgBookings(scope);
  const rows = q.data ?? [];
  const toAssign = rows.filter((b) => b.assignment === "PROVISIONAL" && b.status === "CONFIRMED");
  const rest = rows.filter((b) => !toAssign.includes(b));

  return (
    <div className="space-y-6">
      <ProHeaderBar title={t("orgBookings.title")} description={t("orgBookings.body")} />
      <div role="group" aria-label={t("orgBookings.title")} className="flex gap-1.5">
        {(["upcoming", "past"] as const).map((s) => (
          <Button
            key={s}
            size="sm"
            variant={s === scope ? "primary" : "secondary"}
            aria-pressed={s === scope}
            className="rounded-full"
            onClick={() => setScope(s)}
          >
            {t(`orgBookings.scope.${s}`)}
          </Button>
        ))}
      </div>
      {q.isLoading ? (
        <Skeleton className="h-48" />
      ) : q.isError ? (
        <LoadError onRetry={q.refetch} />
      ) : scope === "past" ? (
        <ProPanel title={t("orgBookings.scope.past")} icon={History} bodyClassName="p-0">
          {rows.length === 0 ? (
            <EmptyState icon={History} title={t("orgBookings.noPast")} className="py-10" />
          ) : (
            <BookingList rows={rows} />
          )}
        </ProPanel>
      ) : (
        <>
          {toAssign.length > 0 && (
            <ProPanel
              title={t("orgBookings.toAssign", { count: toAssign.length })}
              icon={UserCheck}
              bodyClassName="p-0"
            >
              <BookingList rows={toAssign} />
            </ProPanel>
          )}
          <ProPanel title={t("orgBookings.upcoming")} icon={CalendarClock} bodyClassName="p-0">
            {rest.length === 0 ? (
              <EmptyState
                icon={CalendarCheck}
                title={toAssign.length ? t("orgBookings.noOther") : t("orgBookings.noUpcoming")}
                description={toAssign.length ? undefined : t("orgBookings.noUpcomingBody")}
                className="py-10"
              />
            ) : (
              <BookingList rows={rest} />
            )}
          </ProPanel>
        </>
      )}
    </div>
  );
}

function BookingList({ rows }: { rows: OrgBookingDto[] }) {
  return (
    <ul className="divide-y divide-line">
      {rows.map((b) => (
        <BookingRow key={b.id} b={b} />
      ))}
    </ul>
  );
}

function BookingRow({ b }: { b: OrgBookingDto }) {
  const { t } = useTranslation();
  const f = useFormat();
  const qc = useQueryClient();
  const toast = useToast();
  const [moving, setMoving] = React.useState(false);
  const [cancelling, setCancelling] = React.useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["org-bookings"] });
  const confirm = useMutation({
    mutationFn: () => api.post(`/org/bookings/${b.id}/confirm`),
    onSuccess: () => {
      toast({ title: t("orgBookings.confirmed", { name: memberName(b.member) }), tone: "success" });
      void refresh();
    },
    onError: (e) => {
      toast({ title: apiErrorMessage(t, e), tone: "error" });
      void refresh();
    },
  });
  const provisional = b.assignment === "PROVISIONAL" && b.status === "CONFIRMED";
  return (
    <li className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0 space-y-1.5">
        <p className="font-semibold text-navy">
          {f.day(b.startsAt)} · {f.time(b.startsAt)}
        </p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
          <span>
            {t(`sessionTypes.${b.sessionType}`)} · {t("common.minutes", { count: b.durationMinutes })}
          </span>
          <span className="inline-flex items-center gap-1">
            <Languages className="h-3.5 w-3.5" aria-hidden />
            {t("orgBookings.language", { language: t(`languages.${b.language}`) })}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 text-sm text-ink">
            <Avatar name={b.member.fullName} src={assetUrl(b.member.photoUrl)} size={24} />
            {memberName(b.member)}
          </span>
          {b.status !== "CONFIRMED" ? (
            <StatusBadge family="booking" status={b.status} t={t} />
          ) : provisional ? (
            <Badge tone="warning">{t("orgBookings.held")}</Badge>
          ) : (
            <Badge tone="success">{t("orgBookings.assigned")}</Badge>
          )}
        </div>
        {provisional && b.assignDeadline && (
          <p className="flex items-center gap-1 text-xs text-ink-muted">
            <Clock className="h-3.5 w-3.5" aria-hidden />
            {t("orgBookings.deadline", { when: `${f.day(b.assignDeadline)} ${f.time(b.assignDeadline)}` })}
          </p>
        )}
      </div>
      {b.canChange && (
        <div className="flex shrink-0 flex-wrap gap-2">
          {provisional && (
            <Button
              size="sm"
              className="rounded-full"
              loading={confirm.isPending}
              onClick={() => confirm.mutate()}
            >
              {t("orgBookings.confirm")}
            </Button>
          )}
          <Button size="sm" variant="secondary" className="rounded-full" onClick={() => setMoving(true)}>
            {t("orgBookings.change")}
          </Button>
          <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setCancelling(true)}>
            {t("orgBookings.cancel")}
          </Button>
        </div>
      )}
      <Dialog
        open={moving}
        onOpenChange={setMoving}
        title={t("orgBookings.changeTitle")}
        description={t("orgBookings.changeBody", { when: `${f.day(b.startsAt)} ${f.time(b.startsAt)}` })}
        closeLabel={t("common.close")}
      >
        {moving && <ChooseMember b={b} onDone={() => setMoving(false)} />}
      </Dialog>
      <Dialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={t("orgBookings.cancelTitle")}
        description={t("orgBookings.cancelBody")}
        closeLabel={t("common.close")}
      >
        {cancelling && <CancelForm b={b} onDone={() => setCancelling(false)} />}
      </Dialog>
    </li>
  );
}

function ChooseMember({ b, onDone }: { b: OrgBookingDto; onDone: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["org-booking-candidates", b.id],
    queryFn: () => api.get<OrgCandidateDto[]>(`/org/bookings/${b.id}/candidates`),
  });
  const move = useMutation({
    mutationFn: (professionalId: string) => api.post(`/org/bookings/${b.id}/reassign`, { professionalId }),
    onSuccess: (_r, pid) => {
      const name = q.data?.find((c) => c.professionalId === pid);
      toast({ title: t("orgBookings.confirmed", { name: name ? memberName(name) : "" }), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["org-bookings"] });
      onDone();
    },
    onError: (e) => {
      toast({ title: apiErrorMessage(t, e), tone: "error" });
      void q.refetch();
    },
  });
  if (q.isLoading) return <Skeleton className="h-32" />;
  if (q.isError) return <LoadError onRetry={q.refetch} />;
  const list = q.data ?? [];
  if (list.length <= 1 && list.every((c) => c.current))
    return <Alert tone="info">{t("orgBookings.nobodyElse")}</Alert>;
  return (
    <ul className="divide-y divide-line border border-line">
      {list.map((c) => (
        <li key={c.professionalId} className="flex items-center justify-between gap-3 px-4 py-3">
          <span className="flex min-w-0 items-center gap-3">
            <Avatar name={c.fullName} src={assetUrl(c.photoUrl)} size={36} className="shrink-0" />
            <span className="min-w-0">
              <span className="block truncate font-medium text-navy">{memberName(c)}</span>
              <span className="block text-xs text-ink-muted">
                {t("orgBookings.load", { count: c.sessionsThatDay })}
              </span>
            </span>
          </span>
          {c.current && b.assignment === "CONFIRMED" ? (
            <Badge tone="success">{t("orgBookings.current")}</Badge>
          ) : (
            <Button
              size="sm"
              variant={c.current ? "primary" : "secondary"}
              className="shrink-0 rounded-full"
              loading={move.isPending && move.variables === c.professionalId}
              disabled={move.isPending}
              onClick={() => move.mutate(c.professionalId)}
            >
              {c.current ? t("orgBookings.confirm") : t("orgBookings.give")}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

function CancelForm({ b, onDone }: { b: OrgBookingDto; onDone: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [reason, setReason] = React.useState("");
  const ok = reason.trim().length >= 3;
  const cancel = useMutation({
    mutationFn: () => api.post(`/org/bookings/${b.id}/cancel`, { reason: reason.trim() }),
    onSuccess: () => {
      toast({ title: t("orgBookings.cancelled"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["org-bookings"] });
      onDone();
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  return (
    <div className="space-y-4">
      <Field label={t("orgBookings.reason")} hint={t("orgBookings.reasonHint")}>
        <Textarea value={reason} maxLength={300} rows={3} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" className="rounded-full" onClick={onDone}>
          {t("common.back")}
        </Button>
        <Button
          variant="danger"
          className="rounded-full"
          disabled={!ok}
          loading={cancel.isPending}
          onClick={() => cancel.mutate()}
        >
          {t("orgBookings.cancelConfirm")}
        </Button>
      </div>
    </div>
  );
}
