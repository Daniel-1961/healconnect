// FR-19 / FR-20: client documents with per-professional sharing, and prescriptions.
import {
  CLIENT_DOCUMENT_KINDS,
  CLIENT_UPLOAD_TYPES,
  MAX_UPLOAD_BYTES,
  TIMEZONE_ADDIS,
  fmtFileSize,
} from "@healconnect/shared";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Select,
  Skeleton,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileLock2, FileText, Pill, Trash2, Upload } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { LoadError } from "../../components/Query";
import { apiErrorMessage } from "../../lib/forms";
import { uploadWithProgress } from "../../lib/upload";

interface Doc {
  id: string;
  kind: string;
  fileName: string;
  sizeBytes: number;
  createdAt: string;
  sharedWith: { id: string; name: string }[];
}
interface Rx {
  id: string;
  status: string;
  issuedAt: string;
  doctorName: string;
  licenseNumber: string;
  items: { medicine: string; dose: string; frequency: string; durationDays: number }[];
  notes: string | null;
  cancelReason: string | null;
}

/**
 * Open a file through its 5-minute signed link. The tab opens first (popup blockers); when the link cannot
 * be had, the blank tab is closed again and the reason shown (SES-11).
 */
function useOpenSigned() {
  const { t } = useTranslation();
  const toast = useToast();
  return React.useCallback(
    async (path: string) => {
      const w = window.open("", "_blank");
      try {
        const { url } = await api.get<{ url: string }>(path);
        if (w) w.location.href = url;
        else window.location.assign(url);
      } catch (e) {
        w?.close();
        toast({ title: apiErrorMessage(t, e), tone: "error" });
      }
    },
    [t, toast],
  );
}

export default function DocumentsPage() {
  const { t } = useTranslation();
  return (
    <div className="hc-container max-w-3xl py-8">
      <h1 className="text-2xl font-bold text-navy">{t("docs.title")}</h1>
      <p className="mt-1 text-ink-muted">{t("docs.subtitle")}</p>
      <Tabs defaultValue="docs" className="mt-6">
        <TabsList>
          <TabsTrigger value="docs">{t("docs.title")}</TabsTrigger>
          <TabsTrigger value="rx">{t("docs.prescriptions")}</TabsTrigger>
        </TabsList>
        <TabsContent value="docs">
          <DocList />
        </TabsContent>
        <TabsContent value="rx">
          <RxList />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function DocList() {
  const { t } = useTranslation();
  const f = useFormat();
  const qc = useQueryClient();
  const toast = useToast();
  // ?share=<professionalId>: coming from an international second opinion booking (FR-23)
  const [params] = useSearchParams();
  const shareWith = params.get("share") ?? undefined;
  const q = useQuery({
    queryKey: ["documents", shareWith],
    queryFn: () =>
      api.get<{ documents: Doc[]; professionals: { id: string; name: string }[] }>("/documents", {
        with: shareWith,
      }),
  });
  const [kind, setKind] = React.useState("LAB_RESULT");
  const [busy, setBusy] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [fileError, setFileError] = React.useState<string>();
  const fileInput = React.useRef<HTMLInputElement>(null);
  const openSigned = useOpenSigned();
  const [del, setDel] = React.useState<Doc | null>(null);
  // Sharing asks first; stopping does not (it only takes access away). SAF-09
  const [askShare, setAskShare] = React.useState<{ doc: Doc; pro: { id: string; name: string } } | null>(
    null,
  );
  const refresh = () => qc.invalidateQueries({ queryKey: ["documents"] });
  const share = useMutation({
    mutationFn: ({ id, pro, on }: { id: string; pro: { id: string; name: string }; on: boolean }) =>
      on ? api.put(`/documents/${id}/share/${pro.id}`) : api.delete(`/documents/${id}/share/${pro.id}`),
    onSuccess: async (_d, v) => {
      await refresh();
      setAskShare(null);
      toast({
        title: v.on
          ? t("docs.sharedToast", { name: v.pro.name })
          : t("docs.unsharedToast", { name: v.pro.name }),
        tone: "success",
      });
    },
    onError: (e, v) => {
      if (!v.on) toast({ title: apiErrorMessage(t, e), tone: "error" });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/documents/${id}`),
    onSuccess: () => {
      setDel(null);
      toast({ title: t("docs.deleted"), tone: "success" });
      void refresh();
    },
  });
  const id = React.useId();

  return (
    <div className="space-y-4">
      <Card className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex-1">
          <span className="hc-label">{t("docs.kind")}</span>
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            {CLIENT_DOCUMENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`docs.kinds.${k}`)}
              </option>
            ))}
          </Select>
        </label>
        {/* A real button that opens the file picker; off while a file is uploading (SES-10) */}
        <Button loading={busy} onClick={() => fileInput.current?.click()} aria-describedby={`${id}-hint`}>
          <Upload className="h-5 w-5" aria-hidden />
          {t("docs.upload")}
        </Button>
        <input
          ref={fileInput}
          id={id}
          type="file"
          accept={CLIENT_UPLOAD_TYPES.join(",")}
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            // Size and type first, so nobody waits for a file the server will refuse
            // Some browsers give no type: then the file name decides
            const typeOk = file.type
              ? (CLIENT_UPLOAD_TYPES as readonly string[]).includes(file.type)
              : /\.(pdf|jpe?g|png)$/i.test(file.name);
            if (!typeOk) return setFileError(t("docs.wrongType"));
            if (file.size > MAX_UPLOAD_BYTES)
              return setFileError(t("docs.tooBig", { size: fmtFileSize(MAX_UPLOAD_BYTES) }));
            setFileError(undefined);
            setBusy(true);
            setProgress(0);
            const form = new FormData();
            form.append("kind", kind);
            form.append("file", file);
            try {
              await uploadWithProgress("/documents", form, setProgress);
              await refresh();
              toast({ title: t("docs.uploaded"), tone: "success" });
            } catch (err) {
              setFileError(apiErrorMessage(t, err));
            } finally {
              setBusy(false);
            }
          }}
        />
      </Card>
      {busy && (
        <div
          role="progressbar"
          aria-label={t("docs.uploading", { percent: progress })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <p className="mb-1 text-sm text-ink-muted">{t("docs.uploading", { percent: progress })}</p>
          <div className="h-2 rounded-full bg-line">
            <div className="h-2 rounded-full bg-teal transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}
      {fileError && (
        <p role="alert" className="text-sm font-medium text-danger">
          {fileError}
        </p>
      )}
      <p id={`${id}-hint`} className="text-sm text-ink-muted">
        {t("pro.fileHint")}
      </p>
      {q.isLoading && <Skeleton className="h-32" />}
      {q.isError && !q.data && <LoadError onRetry={q.refetch} />}
      {q.data?.documents.length === 0 && (
        <EmptyState icon={FileLock2} title={t("docs.empty")} description={t("docs.emptyBody")} />
      )}
      <ul className="space-y-3">
        {q.data?.documents.map((d) => (
          <li key={d.id}>
            <Card>
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 gap-3">
                  <FileText className="mt-0.5 h-5 w-5 shrink-0 text-teal" aria-hidden />
                  <div className="min-w-0">
                    <p className="truncate font-medium text-navy">{d.fileName}</p>
                    <p className="text-sm text-ink-muted">
                      {t(`docs.kinds.${d.kind}`)} · {f.date(d.createdAt)} · {fmtFileSize(d.sizeBytes)}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void openSigned(`/documents/${d.id}/url`)}
                  >
                    {t("docs.view")}
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`${t("common.remove")} ${d.fileName}`}
                    onClick={() => setDel(d)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              </div>
              <div className="mt-3 border-t border-line pt-3">
                <p className="text-sm text-ink-muted">
                  {d.sharedWith.length > 0
                    ? `${t("docs.sharedWith")}: ${d.sharedWith.map((s) => s.name).join(", ")}`
                    : t("docs.notShared")}
                </p>
                {q.data.professionals.length === 0 ? (
                  <p className="mt-1 text-sm text-ink-muted">{t("docs.noProfessionals")}</p>
                ) : (
                  <div className="mt-1 divide-y divide-line">
                    {q.data.professionals.map((p) => {
                      const on = d.sharedWith.some((s) => s.id === p.id);
                      return (
                        <Switch
                          key={p.id}
                          checked={on}
                          // One change at a time per file, so a double tap cannot undo itself
                          disabled={share.isPending && share.variables?.id === d.id}
                          onCheckedChange={(next) =>
                            next
                              ? setAskShare({ doc: d, pro: p })
                              : share.mutate({ id: d.id, pro: p, on: false })
                          }
                          label={t("docs.canSee", { name: p.name })}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={!!askShare}
        onOpenChange={(o) => {
          if (!o) {
            setAskShare(null);
            share.reset();
          }
        }}
        title={t("docs.shareTitle", { name: askShare?.pro.name ?? "" })}
        description={t("docs.shareBody", {
          name: askShare?.pro.name ?? "",
          file: askShare?.doc.fileName ?? "",
        })}
        confirmLabel={t("docs.shareConfirm")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        loading={share.isPending}
        error={share.isError && share.variables?.on ? apiErrorMessage(t, share.error) : null}
        onConfirm={() => askShare && share.mutate({ id: askShare.doc.id, pro: askShare.pro, on: true })}
      />
      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => {
          if (!o) {
            setDel(null);
            remove.reset();
          }
        }}
        title={t("docs.deleteConfirm")}
        description={t("docs.deleteBody", { file: del?.fileName ?? "" })}
        confirmLabel={t("common.remove")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        tone="danger"
        loading={remove.isPending}
        error={remove.isError ? apiErrorMessage(t, remove.error) : null}
        onConfirm={() => del && remove.mutate(del.id)}
      />
    </div>
  );
}

function RxList() {
  const { t } = useTranslation();
  // Prescriptions are Ethiopian documents: their dates are in Addis Ababa time (SES-15)
  const f = useFormat(TIMEZONE_ADDIS);
  const openSigned = useOpenSigned();
  const q = useQuery({ queryKey: ["prescriptions"], queryFn: () => api.get<Rx[]>("/prescriptions") });
  if (q.isLoading) return <Skeleton className="h-32" />;
  if (q.isError && !q.data) return <LoadError onRetry={q.refetch} />;
  if (!q.data?.length) return <EmptyState headingLevel={2} icon={Pill} title={t("docs.noPrescriptions")} />;
  return (
    <ul className="space-y-3">
      {q.data.map((rx) => (
        <li key={rx.id}>
          <Card>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-navy">{rx.doctorName}</p>
                <p className="text-sm text-ink-muted">
                  {f.date(rx.issuedAt)} · {t("rx.license")} {rx.licenseNumber}
                </p>
              </div>
              {rx.status === "CANCELLED" ? (
                <Badge tone="danger">{t("docs.cancelledRx")}</Badge>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void openSigned(`/prescriptions/${rx.id}/pdf`)}
                >
                  {t("docs.download")}
                </Button>
              )}
            </div>
            <ul className="mt-3 space-y-1 text-sm">
              {rx.items.map((it, i) => (
                <li key={i}>
                  <span className="font-medium text-ink">{it.medicine}</span> · {it.dose} · {it.frequency} ·{" "}
                  {t("rx.daysCount", { count: it.durationDays })}
                </li>
              ))}
            </ul>
            {rx.notes && <p className="mt-2 rounded-lg bg-page p-2 text-sm">{rx.notes}</p>}
            {rx.cancelReason && <p className="mt-2 text-sm text-danger">{rx.cancelReason}</p>}
          </Card>
        </li>
      ))}
    </ul>
  );
}
