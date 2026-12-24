// FR-19 / FR-20: client documents with per-professional sharing, and prescriptions.
import {
  CLIENT_DOCUMENT_KINDS,
  CLIENT_UPLOAD_TYPES,
  MAX_UPLOAD_BYTES,
  TIMEZONE_ADDIS,
  fmtFileSize,
} from "@healconnect/shared";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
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
import {
  Download,
  Eye,
  FileLock2,
  FileText,
  MessageSquareText,
  Pill,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { LoadError } from "../../components/Query";
import { apiErrorMessage } from "../../lib/forms";
import { useOpenSigned } from "../../lib/openSigned";
import { useSeo } from "../../lib/seo";
import { uploadWithProgress } from "../../lib/upload";

interface Doc {
  id: string;
  kind: string;
  fileName: string;
  sizeBytes: number;
  createdAt: string;
  sharedWith: { id: string; name: string; opinionRequested: boolean }[];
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

const FULL_WIDTH = "w-full px-4 sm:px-6 lg:px-10 xl:px-14";

export default function DocumentsPage() {
  const { t } = useTranslation();
  useSeo(t("docs.title"), t("docs.subtitle"));
  return (
    <div>
      {/* Full-width dark clinical header */}
      <section className="relative overflow-hidden bg-inverse text-inverse-fg">
        <svg
          viewBox="0 0 1440 200"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <polygon points="0,200 420,70 940,175 1440,45 1440,200" className="fill-teal/15" />
          <polygon points="0,200 280,140 760,200 1220,95 1440,150 1440,200" className="fill-white/5" />
        </svg>
        <div className={`relative py-8 sm:py-10 ${FULL_WIDTH}`}>
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold uppercase tracking-wider text-white/90">
              <FileLock2 className="h-3.5 w-3.5 text-[#38B2AC]" aria-hidden />
              {t("nav.documents")}
            </span>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
              {t("docs.title")}
            </h1>
            <p className="mt-1.5 text-sm text-white/80 sm:text-base">{t("docs.subtitle")}</p>
          </div>
        </div>
      </section>

      <div className={`py-8 ${FULL_WIDTH}`}>
        <Tabs defaultValue="docs">
          <TabsList className="rounded-sm border border-line bg-surface p-1 shadow-soft">
            <TabsTrigger value="docs" className="rounded-sm px-5">
              {t("docs.title")}
            </TabsTrigger>
            <TabsTrigger value="rx" className="rounded-sm px-5">
              {t("docs.prescriptions")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="docs" className="mt-6">
            <DocList />
          </TabsContent>
          <TabsContent value="rx" className="mt-6">
            <RxList />
          </TabsContent>
        </Tabs>
      </div>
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
  const [dragOver, setDragOver] = React.useState(false);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const openSigned = useOpenSigned();
  const [del, setDel] = React.useState<Doc | null>(null);
  // Sharing asks first; stopping does not (it only takes access away). SAF-09
  const [askShare, setAskShare] = React.useState<{ doc: Doc; pro: { id: string; name: string } } | null>(
    null,
  );
  // Second opinion: asked for here, when sharing or later, instead of in the booking form (FR-19)
  const [askOpinion, setAskOpinion] = React.useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["documents"] });
  const share = useMutation({
    mutationFn: ({
      id,
      pro,
      on,
      opinion,
    }: {
      id: string;
      pro: { id: string; name: string };
      on: boolean;
      opinion?: boolean;
    }) =>
      on
        ? api.put(`/documents/${id}/share/${pro.id}`, opinion ? { opinion: true } : {})
        : api.delete(`/documents/${id}/share/${pro.id}`),
    onSuccess: async (_d, v) => {
      await refresh();
      setAskShare(null);
      setAskOpinion(false);
      toast({
        title: !v.on
          ? t("docs.unsharedToast", { name: v.pro.name })
          : v.opinion
            ? t("docs.opinionToast", { name: v.pro.name })
            : t("docs.sharedToast", { name: v.pro.name }),
        tone: "success",
      });
    },
    onError: (e, v) => {
      // Errors while sharing show in the dialog; the others as a message
      if (!v.on || !askShare) toast({ title: apiErrorMessage(t, e), tone: "error" });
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

  const uploadFile = async (file: File) => {
    if (busy) return;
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
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[360px_1fr]">
      {/* Upload sidebar card */}
      <aside className="border border-line border-t-4 border-t-teal bg-surface shadow-soft lg:sticky lg:top-24">
        <div className="flex items-center gap-2 border-b border-line bg-page/60 px-5 py-3.5">
          <Upload className="h-4 w-4 text-teal" aria-hidden />
          <h2 className="text-xs font-bold uppercase tracking-wider text-navy">{t("docs.upload")}</h2>
        </div>
        <div className="space-y-4 p-5">
          <label className="block">
            <span className="hc-label">{t("docs.kind")}</span>
            <Select value={kind} onChange={(e) => setKind(e.target.value)}>
              {CLIENT_DOCUMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`docs.kinds.${k}`)}
                </option>
              ))}
            </Select>
          </label>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void uploadFile(file);
            }}
            className={`border border-dashed p-5 text-center transition-colors ${
              dragOver ? "border-teal bg-teal-soft/40" : "border-line-strong bg-page/40"
            }`}
          >
            {/* A real button that opens the file picker; off while a file is uploading (SES-10) */}
            <Button
              loading={busy}
              className="w-full rounded-full"
              onClick={() => fileInput.current?.click()}
              aria-describedby={`${id}-hint`}
            >
              <Upload className="h-4 w-4" aria-hidden />
              {t("docs.upload")}
            </Button>
            <p id={`${id}-hint`} className="mt-3 text-xs leading-relaxed text-ink-muted">
              {t("pro.fileHint")}
            </p>
          </div>

          <input
            ref={fileInput}
            id={id}
            type="file"
            accept={CLIENT_UPLOAD_TYPES.join(",")}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void uploadFile(file);
            }}
          />

          {busy && (
            <div
              role="progressbar"
              aria-label={t("docs.uploading", { percent: progress })}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
            >
              <p className="mb-1.5 text-xs font-medium text-ink-muted">
                {t("docs.uploading", { percent: progress })}
              </p>
              <div className="h-2 overflow-hidden rounded-full bg-page">
                <div
                  className="h-full rounded-full bg-teal transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {fileError && (
            <div role="alert">
              <Alert tone="danger" className="rounded-none text-sm">
                {fileError}
              </Alert>
            </div>
          )}
        </div>
      </aside>

      {/* Documents grid */}
      <div className="min-w-0">
        {q.isLoading && (
          <div className="grid gap-4 xl:grid-cols-2">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-44 rounded-none" />
            ))}
          </div>
        )}
        {q.isError && !q.data && <LoadError onRetry={q.refetch} />}
        {q.data?.documents.length === 0 && (
          <div className="border border-line bg-surface py-12 shadow-soft">
            <EmptyState icon={FileLock2} title={t("docs.empty")} description={t("docs.emptyBody")} />
          </div>
        )}

        {(q.data?.documents.length ?? 0) > 0 && (
          <ul className="grid items-stretch gap-5 xl:grid-cols-2">
            {q.data!.documents.map((d) => (
              <li key={d.id} className="flex">
                <article className="flex w-full flex-col justify-between border border-line border-t-2 border-t-teal bg-surface shadow-soft">
                  <div className="flex items-start justify-between gap-3 border-b border-line bg-page/55 p-4">
                    <div className="flex min-w-0 gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-teal-soft text-teal-dark">
                        <FileText className="h-4 w-4" aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-bold text-navy">{d.fileName}</p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {t(`docs.kinds.${d.kind}`)} · {f.date(d.createdAt)} · {fmtFileSize(d.sizeBytes)}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        className="rounded-full"
                        onClick={() => void openSigned(`/documents/${d.id}/url`)}
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden />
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

                  <div className="flex-1 space-y-2.5 p-4">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                      <ShieldCheck className="h-4 w-4 shrink-0 text-teal" aria-hidden />
                      <span>
                        {d.sharedWith.length > 0
                          ? `${t("docs.sharedWith")}: ${d.sharedWith.map((s) => s.name).join(", ")}`
                          : t("docs.notShared")}
                      </span>
                    </p>
                    {q.data!.professionals.length === 0 ? (
                      <p className="text-xs text-ink-muted">{t("docs.noProfessionals")}</p>
                    ) : (
                      <div className="divide-y divide-line border border-line bg-page/30 px-3">
                        {q.data!.professionals.map((p) => {
                          const shared = d.sharedWith.find((s) => s.id === p.id);
                          const busyHere = share.isPending && share.variables?.id === d.id;
                          return (
                            <div key={p.id} className="py-1">
                              <Switch
                                checked={!!shared}
                                // One change at a time per file, so a double tap cannot undo itself
                                disabled={busyHere}
                                onCheckedChange={(next) =>
                                  next
                                    ? setAskShare({ doc: d, pro: p })
                                    : share.mutate({ id: d.id, pro: p, on: false })
                                }
                                label={t("docs.canSee", { name: p.name })}
                              />
                              {shared &&
                                (shared.opinionRequested ? (
                                  <p className="mb-1.5 ms-1 flex items-center gap-1.5 text-xs font-medium text-teal-dark">
                                    <MessageSquareText className="h-3.5 w-3.5" aria-hidden />
                                    {t("docs.opinionAsked")}
                                  </p>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="mb-1 h-auto min-h-touch px-1 text-xs text-teal-dark"
                                    disabled={busyHere}
                                    onClick={() =>
                                      share.mutate({ id: d.id, pro: p, on: true, opinion: true })
                                    }
                                  >
                                    <MessageSquareText className="h-3.5 w-3.5" aria-hidden />
                                    {t("docs.askOpinion")}
                                  </Button>
                                ))}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </article>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={!!askShare}
        onOpenChange={(o) => {
          if (!o) {
            setAskShare(null);
            setAskOpinion(false);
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
        onConfirm={() =>
          askShare && share.mutate({ id: askShare.doc.id, pro: askShare.pro, on: true, opinion: askOpinion })
        }
      >
        <div>
          <Checkbox
            checked={askOpinion}
            onCheckedChange={(v) => setAskOpinion(v === true)}
            label={t("docs.secondOpinion")}
          />
          <p className="ms-8 text-xs text-ink-muted">
            {t("docs.secondOpinionHint", { name: askShare?.pro.name ?? "" })}
          </p>
        </div>
      </ConfirmDialog>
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
  if (q.isLoading)
    return (
      <div className="grid gap-5 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <Skeleton key={i} className="h-44 rounded-none" />
        ))}
      </div>
    );
  if (q.isError && !q.data) return <LoadError onRetry={q.refetch} />;
  if (!q.data?.length)
    return (
      <div className="border border-line bg-surface py-12 shadow-soft">
        <EmptyState headingLevel={2} icon={Pill} title={t("docs.noPrescriptions")} />
      </div>
    );
  return (
    <ul className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
      {q.data.map((rx) => {
        const cancelled = rx.status === "CANCELLED";
        return (
          <li key={rx.id} className="flex">
            <article
              className={`flex w-full flex-col justify-between border border-line border-t-4 bg-surface shadow-soft ${
                cancelled ? "border-t-danger" : "border-t-teal"
              }`}
            >
              <div className="flex items-start justify-between gap-3 border-b border-line bg-page/55 px-5 py-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm bg-teal-soft text-teal-dark">
                    <Pill className="h-5 w-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-bold text-navy">{rx.doctorName}</p>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {f.date(rx.issuedAt)} · {t("rx.license")} {rx.licenseNumber}
                    </p>
                  </div>
                </div>
                {cancelled ? (
                  <Badge tone="danger">{t("docs.cancelledRx")}</Badge>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="shrink-0 rounded-full"
                    onClick={() => void openSigned(`/prescriptions/${rx.id}/pdf`)}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden />
                    {t("docs.download")}
                  </Button>
                )}
              </div>

              <div className="flex-1 space-y-3 p-5">
                <ul className="divide-y divide-line border border-line bg-page/30 text-sm">
                  {rx.items.map((it, i) => (
                    <li key={i} className="px-3.5 py-2.5">
                      <span className="font-semibold text-navy">{it.medicine}</span>
                      <span className="block text-xs text-ink-muted">
                        {it.dose} · {it.frequency} · {t("rx.daysCount", { count: it.durationDays })}
                      </span>
                    </li>
                  ))}
                </ul>
                {rx.notes && (
                  <p className="border-l-2 border-l-teal bg-teal-soft/50 px-3 py-2 text-sm text-ink">
                    {rx.notes}
                  </p>
                )}
                {rx.cancelReason && <p className="text-sm font-medium text-danger">{rx.cancelReason}</p>}
              </div>
            </article>
          </li>
        );
      })}
    </ul>
  );
}
