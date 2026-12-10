// Masked phone session (FR-18): the system calls both sides, or gives a temporary number to dial.
// Real numbers are never shown. Visible from 10 minutes before the start until 15 minutes after the end.
import { joinWindow } from "@healconnect/shared";
import { Alert, Button, useToast } from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Phone, PhoneCall } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";

interface PhoneStatus {
  proxyNumber: string | null;
  lastCall: { status: string; durationSec: number; createdAt: string } | null;
  callsLeft: number;
}

export function inPhoneWindow(b: { startsAt: string; endsAt: string }, now = Date.now()) {
  const { opensAt, closesAt } = joinWindow(b);
  return now >= opensAt && now <= closesAt;
}

export function PhoneSessionPanel({ bookingId }: { bookingId: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const key = ["phone", bookingId];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.get<PhoneStatus>(`/sessions/by-booking/${bookingId}/phone`),
    refetchInterval: (query) => (query.state.data?.lastCall?.status === "ringing" ? 4000 : 20_000),
  });
  const onDone = (d: PhoneStatus) => qc.setQueryData(key, d);
  const onError = (e: unknown) => toast({ title: apiErrorMessage(t, e), tone: "error" });
  const call = useMutation({
    mutationFn: () => api.post<PhoneStatus>(`/sessions/by-booking/${bookingId}/phone/call`),
    onSuccess: onDone,
    onError,
  });
  const proxy = useMutation({
    mutationFn: () => api.post<PhoneStatus>(`/sessions/by-booking/${bookingId}/phone/proxy`),
    onSuccess: onDone,
    onError,
  });
  const s = q.data;
  const ringing = s?.lastCall?.status === "ringing";
  return (
    <div className="mt-3 space-y-3 rounded-card bg-teal-soft p-3" aria-live="polite">
      <p className="font-semibold text-navy">{t("phone.title")}</p>
      {ringing && <Alert tone="info">{t("phone.ringing")}</Alert>}
      {s?.lastCall && !ringing && (
        <p className="text-sm text-ink-muted">
          {t("phone.lastCall", {
            status: t(`phone.statuses.${s.lastCall.status}`, { defaultValue: s.lastCall.status }),
          })}
        </p>
      )}
      {s?.proxyNumber && (
        <div>
          <Button asChild variant="secondary">
            <a href={`tel:${s.proxyNumber}`}>
              <Phone className="h-4 w-4" aria-hidden />
              {t("phone.dial", { number: s.proxyNumber })}
            </a>
          </Button>
          <p className="mt-1 text-sm text-ink-muted">{t("phone.numberHint")}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => call.mutate()}
          loading={call.isPending}
          disabled={ringing || s?.callsLeft === 0}
        >
          <PhoneCall className="h-4 w-4" aria-hidden />
          {t("phone.callNow")}
        </Button>
        {!s?.proxyNumber && (
          <Button variant="secondary" onClick={() => proxy.mutate()} loading={proxy.isPending}>
            {t("phone.getNumber")}
          </Button>
        )}
      </div>
      {s && s.callsLeft < 5 && (
        <p className="text-xs text-ink-muted">{t("phone.callsLeft", { count: s.callsLeft })}</p>
      )}
    </div>
  );
}
