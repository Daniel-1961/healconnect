// Professional booking actions with a confirmation step and a clear result (PRO-06, SAF-11).
// Accept needs no confirmation; decline, cancel and "missed" ask first, because they move money and
// cannot be undone. The server refunds and tells the client; the toast says so.
import { ConfirmDialog, useToast } from "@healconnect/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";

export type ProConfirmAction = "decline" | "cancel" | "no-show";
export interface ProActionTarget {
  id: string;
  clientName: string;
}

/** A missed session can be marked 10 minutes after the start (the server checks the same). */
export const canMarkMissed = (startsAt: string) => new Date(startsAt).getTime() + 10 * 60_000 <= Date.now();

export function useProBookingActions() {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const [asking, setAsking] = React.useState<{ kind: ProConfirmAction; b: ProActionTarget } | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["pro-bookings"] });
    void qc.invalidateQueries({ queryKey: ["pro-dashboard"] });
  };

  const accept = useMutation({
    mutationFn: (id: string) => api.post(`/pro/bookings/${id}/accept`, {}),
    onSuccess: () => {
      toast({ title: t("pro.accepted"), tone: "success" });
      refresh();
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });

  const act = useMutation({
    mutationFn: ({ kind, id, reason }: { kind: ProConfirmAction; id: string; reason: string }) =>
      api.post(`/pro/bookings/${id}/${kind}`, reason ? { reason } : {}),
    onSuccess: (_d, v) => {
      setAsking(null);
      const done = { decline: "pro.declined", cancel: "pro.cancelled", "no-show": "pro.noShowDone" } as const;
      toast({ title: t(done[v.kind]), tone: "success" });
      refresh();
    },
  });

  const name = asking?.b.clientName ?? "";
  const copy = {
    decline: {
      title: t("pro.declineTitle", { name }),
      body: t("pro.declineBody", { name }),
      confirm: t("pro.decline"),
      reason: { label: t("pro.cancelReason"), hint: t("pro.cancelReasonHint"), maxLength: 300 },
    },
    cancel: {
      title: t("pro.cancelTitle", { name }),
      body: t("pro.cancelBody", { name }),
      confirm: t("pro.cancelConfirm"),
      reason: {
        label: t("pro.cancelReason"),
        hint: t("pro.cancelReasonHint"),
        required: true,
        minLength: 5,
        maxLength: 300,
      },
    },
    "no-show": {
      title: t("pro.noShowTitle", { name }),
      body: t("pro.noShowBody"),
      confirm: t("pro.markNoShow"),
      reason: undefined,
    },
  }[asking?.kind ?? "cancel"];

  const dialog = (
    <ConfirmDialog
      open={!!asking}
      onOpenChange={(o) => {
        if (!o) {
          setAsking(null);
          act.reset();
        }
      }}
      title={copy.title}
      description={copy.body}
      confirmLabel={copy.confirm}
      cancelLabel={t("common.back")}
      closeLabel={t("common.close")}
      tone="danger"
      reason={copy.reason}
      loading={act.isPending}
      error={act.isError ? apiErrorMessage(t, act.error) : null}
      onConfirm={(reason) => asking && act.mutate({ kind: asking.kind, id: asking.b.id, reason })}
    />
  );

  // The row whose request is running: its buttons are disabled until it finishes (PRO-09)
  const busyId = accept.isPending ? accept.variables : act.isPending ? act.variables?.id : undefined;

  return {
    accept,
    busyId,
    ask: (kind: ProConfirmAction, b: ProActionTarget) => setAsking({ kind, b }),
    dialog,
    refresh,
  };
}
