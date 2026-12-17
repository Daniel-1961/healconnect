// The professional's session tools, used in the session drawer and on the booking page (PRO-02, PRO-03, PRO-04):
// private notes that save by themselves, the documents the client shared (FR-19) and prescriptions (FR-20).
import { TIMEZONE_ADDIS } from "@healconnect/shared";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  Skeleton,
  StatusBadge,
  Textarea,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Lock, Plus, Trash2 } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { LoadError } from "../../components/Query";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";
import { useOpenSigned } from "../../lib/openSigned";

// ---------- Notes ----------

/**
 * Drafts live outside the component, so switching tabs or closing the drawer never loses text (PRO-03).
 * A draft is dropped once the server has it.
 */
const drafts = new Map<string, string>();
const AUTOSAVE_MS = 1500;

export function NotesEditor({ sessionId, rows = 14 }: { sessionId: string; rows?: number }) {
  const { t } = useTranslation();
  const f = useFormat(TIMEZONE_ADDIS);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["notes", sessionId],
    queryFn: () => api.get<{ body: string; updatedAt: string | null }>(`/sessions/${sessionId}/notes`),
  });
  const [body, setBody] = React.useState<string | null>(() => drafts.get(sessionId) ?? null);
  const [savedAt, setSavedAt] = React.useState<Date | null>(null);
  const text = body ?? q.data?.body ?? "";
  const saved = q.data?.body ?? "";
  const dirty = body !== null && body !== saved;

  const save = useMutation({
    mutationFn: (value: string) => api.put(`/sessions/${sessionId}/notes`, { body: value }),
    onSuccess: (_d, value) => {
      qc.setQueryData(["notes", sessionId], { body: value, updatedAt: new Date().toISOString() });
      if (drafts.get(sessionId) === value) drafts.delete(sessionId);
      setSavedAt(new Date());
    },
  });

  // Save a moment after typing stops. The server needs some text: an emptied note stays a local draft.
  React.useEffect(() => {
    if (!dirty || !text.trim() || save.isPending) return;
    const id = window.setTimeout(() => save.mutate(text), AUTOSAVE_MS);
    return () => window.clearTimeout(id);
  }, [text, dirty, save]);

  // Unsaved text: the browser asks before the page is closed or reloaded
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Leaving the tab or closing the drawer: send what is there now
  const latest = React.useRef({ text, dirty });
  latest.current = { text, dirty };
  React.useEffect(
    () => () => {
      const { text: last, dirty: wasDirty } = latest.current;
      if (wasDirty && last.trim())
        void api.put(`/sessions/${sessionId}/notes`, { body: last }).then(
          () => {
            if (drafts.get(sessionId) === last) drafts.delete(sessionId);
            qc.setQueryData(["notes", sessionId], { body: last, updatedAt: new Date().toISOString() });
          },
          () => undefined,
        );
    },
    [sessionId, qc],
  );

  if (q.isLoading && body === null) return <Skeleton className="h-60" />;
  if (q.isError && body === null) return <LoadError headingLevel={3} onRetry={q.refetch} />;

  const status = save.isPending
    ? t("session.notesSaving")
    : save.isError
      ? null
      : dirty
        ? t("session.notesUnsaved")
        : savedAt
          ? t("session.notesSavedAt", { time: f.time(savedAt) })
          : q.data?.updatedAt
            ? t("session.notesSavedAt", { time: `${f.time(q.data.updatedAt)}, ${f.day(q.data.updatedAt)}` })
            : t("session.notesAutosave");

  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-sm text-ink-muted">
        <Lock className="h-4 w-4 shrink-0" aria-hidden />
        {t("session.notesHint")}
      </p>
      <Textarea
        rows={rows}
        value={text}
        onChange={(e) => {
          drafts.set(sessionId, e.target.value);
          setBody(e.target.value);
        }}
        aria-label={t("session.notes")}
        maxLength={10000}
      />
      {save.isError ? (
        <Alert tone="danger">
          <span className="flex flex-wrap items-center justify-between gap-2">
            {t("session.notesSaveFailed")}
            <Button size="sm" variant="secondary" onClick={() => save.mutate(text)}>
              {t("common.retry")}
            </Button>
          </span>
        </Alert>
      ) : (
        <p className="text-sm text-ink-muted" role="status" aria-live="polite">
          {status}
        </p>
      )}
    </div>
  );
}

// ---------- The client's shared documents ----------

export function ClientDocs({ clientId }: { clientId: string }) {
  const { t } = useTranslation();
  const f = useFormat(TIMEZONE_ADDIS);
  const openSigned = useOpenSigned();
  const q = useQuery({
    queryKey: ["client-docs", clientId],
    queryFn: () =>
      api.get<
        {
          id: string;
          kind: string;
          fileName: string;
          createdAt: string;
          sharedAt: string;
          opinionRequested: boolean;
        }[]
      >(`/pro/clients/${clientId}/documents`),
  });
  if (q.isLoading) return <Skeleton className="h-16" />;
  if (q.isError && !q.data) return <LoadError headingLevel={3} onRetry={q.refetch} />;
  if (!q.data?.length) return <p className="text-ink-muted">{t("docs.noShared")}</p>;
  return (
    <ul className="divide-y divide-line">
      {q.data.map((d) => (
        <li key={d.id} className="flex items-center justify-between gap-2 py-2">
          <span className="flex min-w-0 items-center gap-2">
            <FileText className="h-4 w-4 shrink-0 text-teal" aria-hidden />
            <span className="min-w-0">
              <span className="block truncate">{d.fileName}</span>
              <span className="block text-xs text-ink-muted">
                {t(`docs.kinds.${d.kind}`)} · {t("docs.sharedOn", { date: f.date(d.sharedAt) })}
              </span>
              {/* The client asked for this professional's view on the file (second opinion) */}
              {d.opinionRequested && (
                <Badge tone="teal" className="mt-1">
                  {t("docs.opinionWanted")}
                </Badge>
              )}
            </span>
          </span>
          <Button size="sm" variant="secondary" onClick={() => void openSigned(`/documents/${d.id}/url`)}>
            {t("docs.view")}
          </Button>
        </li>
      ))}
    </ul>
  );
}

// ---------- Prescriptions ----------

interface Item {
  medicine: string;
  dose: string;
  frequency: string;
  durationDays: number;
}
interface Rx {
  id: string;
  status: string;
  issuedAt: string;
  cancelReason: string | null;
  verificationCode: string;
  items: Item[];
  notes: string | null;
}
const blank = (): Item => ({ medicine: "", dose: "", frequency: "", durationDays: 30 });

function RxItems({ items, notes }: { items: Item[]; notes: string | null }) {
  const { t } = useTranslation();
  return (
    <>
      <ul className="space-y-1 text-sm">
        {items.map((it, i) => (
          <li key={i}>
            <span className="font-medium text-ink">{it.medicine}</span> · {it.dose} · {it.frequency} ·{" "}
            {t("rx.daysCount", { count: it.durationDays })}
          </li>
        ))}
      </ul>
      {notes && <p className="mt-2 whitespace-pre-wrap rounded-lg bg-page p-2 text-sm">{notes}</p>}
    </>
  );
}

/** Issued prescriptions with status, PDF and cancel, then the form with a review step (PRO-04). */
export function PrescriptionTool({ sessionId, started }: { sessionId: string; started: boolean }) {
  const { t } = useTranslation();
  const f = useFormat(TIMEZONE_ADDIS);
  const qc = useQueryClient();
  const toast = useToast();
  const openSigned = useOpenSigned();
  const [items, setItems] = React.useState<Item[]>([blank()]);
  const [notes, setNotes] = React.useState("");
  const [reviewing, setReviewing] = React.useState(false);
  const [cancelling, setCancelling] = React.useState<Rx | null>(null);
  const key = ["rx", sessionId];
  const existing = useQuery({
    queryKey: key,
    queryFn: () => api.get<Rx[]>(`/pro/sessions/${sessionId}/prescriptions`),
  });
  const issue = useMutation({
    mutationFn: () =>
      api.post("/prescriptions", {
        sessionId,
        items: items.map((i) => ({ ...i, medicine: i.medicine.trim() })),
        notes: notes.trim() || undefined,
      }),
    onSuccess: () => {
      toast({ title: t("rx.issued"), tone: "success" });
      setItems([blank()]);
      setNotes("");
      setReviewing(false);
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  const cancel = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.post(`/prescriptions/${id}/cancel`, { reason }),
    onSuccess: () => {
      setCancelling(null);
      toast({ title: t("rx.cancelled"), tone: "success" });
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  const valid = items.every(
    (i) => i.medicine.trim().length >= 2 && i.dose.trim() && i.frequency.trim() && i.durationDays > 0,
  );
  const set = (i: number, patch: Partial<Item>) =>
    setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <div className="space-y-4">
      {existing.isError && !existing.data && <LoadError headingLevel={3} onRetry={existing.refetch} />}
      {!!existing.data?.length && (
        <section className="space-y-2">
          <h3 className="font-semibold text-navy">{t("rx.issuedHere")}</h3>
          {existing.data.map((rx) => (
            <Card key={rx.id} className="space-y-2 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-ink-muted">
                  {f.date(rx.issuedAt)} · {t("rx.checkCode", { code: rx.verificationCode })}
                </span>
                <StatusBadge family="prescription" status={rx.status} t={t} />
              </div>
              <RxItems items={rx.items} notes={rx.notes} />
              {rx.cancelReason && <p className="text-sm text-danger">{rx.cancelReason}</p>}
              {rx.status !== "CANCELLED" && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void openSigned(`/prescriptions/${rx.id}/pdf`)}
                  >
                    {t("docs.download")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-danger hover:bg-danger-soft"
                    onClick={() => setCancelling(rx)}
                  >
                    {t("rx.cancel")}
                  </Button>
                </div>
              )}
            </Card>
          ))}
        </section>
      )}

      {!started ? (
        <Alert tone="info">{t("rx.afterStart")}</Alert>
      ) : reviewing ? (
        <section className="space-y-3">
          <h3 className="font-semibold text-navy">{t("rx.review")}</h3>
          <p className="text-sm text-ink-muted">{t("rx.reviewBody")}</p>
          <Card className="p-3">
            <RxItems items={items} notes={notes.trim() || null} />
          </Card>
          {issue.isError && <Alert tone="danger">{apiErrorMessage(t, issue.error)}</Alert>}
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button block loading={issue.isPending} onClick={() => issue.mutate()}>
              {t("rx.issue")}
            </Button>
            <Button block variant="secondary" disabled={issue.isPending} onClick={() => setReviewing(false)}>
              {t("rx.edit")}
            </Button>
          </div>
        </section>
      ) : (
        <form
          className="space-y-3"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) {
              issue.reset();
              setReviewing(true);
            }
          }}
        >
          <Alert tone="info">{t("rx.notEditable")}</Alert>
          {items.map((it, i) => (
            // Fields are stacked: the drawer is narrow (PRO-04)
            <fieldset key={i} className="space-y-2 rounded-card border border-line p-3">
              <legend className="sr-only">{`${t("rx.medicine")} ${i + 1}`}</legend>
              <Field label={t("rx.medicine")}>
                <Input
                  value={it.medicine}
                  maxLength={120}
                  onChange={(e) => set(i, { medicine: e.target.value })}
                />
              </Field>
              <Field label={t("rx.dose")}>
                <Input value={it.dose} maxLength={60} onChange={(e) => set(i, { dose: e.target.value })} />
              </Field>
              <Field label={t("rx.frequency")}>
                <Input
                  value={it.frequency}
                  maxLength={60}
                  onChange={(e) => set(i, { frequency: e.target.value })}
                />
              </Field>
              <Field label={t("rx.durationDays")}>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={365}
                  value={it.durationDays || ""}
                  onChange={(e) => set(i, { durationDays: Number(e.target.value) })}
                />
              </Field>
              {items.length > 1 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setItems(items.filter((_, j) => j !== i))}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                  {t("common.remove")}
                </Button>
              )}
            </fieldset>
          ))}
          {items.length < 10 && (
            <Button type="button" variant="secondary" size="sm" onClick={() => setItems([...items, blank()])}>
              <Plus className="h-4 w-4" aria-hidden />
              {t("rx.addItem")}
            </Button>
          )}
          <Field label={t("rx.notes")}>
            <Textarea rows={3} value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {!valid && <p className="text-sm text-ink-muted">{t("rx.fillAll")}</p>}
          <Button type="submit" block disabled={!valid}>
            {t("rx.review")}
          </Button>
        </form>
      )}

      <ConfirmDialog
        open={!!cancelling}
        onOpenChange={(o) => {
          if (!o) {
            setCancelling(null);
            cancel.reset();
          }
        }}
        title={t("rx.cancelTitle")}
        description={t("rx.cancelBody")}
        confirmLabel={t("rx.cancel")}
        cancelLabel={t("common.back")}
        closeLabel={t("common.close")}
        tone="danger"
        reason={{ label: t("rx.cancelReason"), required: true, minLength: 3, maxLength: 300 }}
        loading={cancel.isPending}
        error={cancel.isError ? apiErrorMessage(t, cancel.error) : null}
        onConfirm={(reason) => cancelling && cancel.mutate({ id: cancelling.id, reason })}
      />
    </div>
  );
}
