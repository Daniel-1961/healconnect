// FR-19 / FR-20: client documents with per-professional sharing, and prescriptions.
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Select,
  Skeleton,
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
import { apiErrorMessage } from "../../lib/forms";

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

const openSigned = async (path: string) => {
  // Open the tab first (popup blockers), then point it at the 5-minute signed link
  const w = window.open("", "_blank");
  const { url } = await api.get<{ url: string }>(path);
  if (w) w.location.href = url;
  else window.location.assign(url);
};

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
  const [del, setDel] = React.useState<Doc | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["documents"] });
  const share = useMutation({
    mutationFn: ({ id, pro, on }: { id: string; pro: string; on: boolean }) =>
      on ? api.put(`/documents/${id}/share/${pro}`) : api.delete(`/documents/${id}/share/${pro}`),
    onSuccess: refresh,
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/documents/${id}`),
    onSuccess: () => (setDel(null), void refresh()),
  });
  const id = React.useId();

  return (
    <div className="space-y-4">
      <Card className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex-1">
          <span className="hc-label">{t("docs.kind")}</span>
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            {["DIAGNOSIS", "PRESCRIPTION", "LAB_RESULT", "OTHER"].map((k) => (
              <option key={k} value={k}>
                {t(`docs.kinds.${k}`)}
              </option>
            ))}
          </Select>
        </label>
        <label
          htmlFor={id}
          className="inline-flex min-h-touch cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-teal px-5 font-semibold text-white hover:bg-teal-dark"
        >
          <Upload className="h-5 w-5" aria-hidden />
          {busy ? t("common.loading") : t("docs.upload")}
        </label>
        <input
          id={id}
          type="file"
          accept="application/pdf,image/jpeg,image/png"
          className="sr-only"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setBusy(true);
            const form = new FormData();
            form.append("kind", kind);
            form.append("file", file);
            try {
              await api.upload("/documents", form);
              await refresh();
            } catch (err) {
              toast({ title: apiErrorMessage(t, err), tone: "error" });
            } finally {
              setBusy(false);
              e.target.value = "";
            }
          }}
        />
      </Card>
      <p className="text-sm text-ink-muted">{t("pro.fileHint")}</p>
      {q.isLoading && <Skeleton className="h-32" />}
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
                      {t(`docs.kinds.${d.kind}`)} · {new Date(d.createdAt).toLocaleDateString()} ·{" "}
                      {Math.ceil(d.sizeBytes / 1024)} KB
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
                    aria-label={t("common.remove")}
                    onClick={() => setDel(d)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <div className="mt-3 border-t border-line pt-3">
                <p className="text-sm font-medium text-ink">{t("docs.shareWith")}</p>
                {q.data.professionals.length === 0 ? (
                  <p className="text-sm text-ink-muted">{t("docs.noProfessionals")}</p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {q.data.professionals.map((p) => {
                      const on = d.sharedWith.some((s) => s.id === p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          role="switch"
                          aria-checked={on}
                          onClick={() => share.mutate({ id: d.id, pro: p.id, on: !on })}
                          className={`min-h-[40px] rounded-full border px-4 text-sm font-medium ${on ? "border-teal bg-teal text-white" : "border-line bg-surface text-ink hover:border-teal"}`}
                        >
                          {p.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <Dialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title={t("docs.deleteConfirm")}
        description={del?.fileName}
        closeLabel={t("common.close")}
      >
        <div className="flex gap-2">
          <Button variant="danger" loading={remove.isPending} onClick={() => del && remove.mutate(del.id)}>
            {t("common.remove")}
          </Button>
          <Button variant="secondary" onClick={() => setDel(null)}>
            {t("common.cancel")}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

function RxList() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ["prescriptions"], queryFn: () => api.get<Rx[]>("/prescriptions") });
  if (q.isLoading) return <Skeleton className="h-32" />;
  if (!q.data?.length) return <EmptyState icon={Pill} title={t("docs.noPrescriptions")} />;
  return (
    <ul className="space-y-3">
      {q.data.map((rx) => (
        <li key={rx.id}>
          <Card>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-navy">{rx.doctorName}</p>
                <p className="text-sm text-ink-muted">
                  {new Date(rx.issuedAt).toLocaleDateString()} · {t("rx.license")} {rx.licenseNumber}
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
                  {it.durationDays}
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
