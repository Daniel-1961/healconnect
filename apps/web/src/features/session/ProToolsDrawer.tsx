// Professional tools during a session: private notes, documents the client shared (FR-19), prescription (FR-20).
import {
  Alert,
  Button,
  Drawer,
  Field,
  Input,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Lock, Plus, Trash2 } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import { LoadError } from "../../components/Query";
import { apiErrorMessage } from "../../lib/forms";

export function ProToolsDrawer({
  open,
  onOpenChange,
  sessionId,
  clientId,
  canPrescribe,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  sessionId: string;
  clientId?: string;
  canPrescribe?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t("session.notes")}
      closeLabel={t("common.close")}
      side="right"
    >
      <Tabs defaultValue="notes">
        <TabsList className="w-full">
          <TabsTrigger value="notes">{t("session.notes")}</TabsTrigger>
          <TabsTrigger value="docs">{t("docs.title")}</TabsTrigger>
          {canPrescribe && <TabsTrigger value="rx">{t("docs.prescriptions")}</TabsTrigger>}
        </TabsList>
        <TabsContent value="notes">
          <Notes sessionId={sessionId} enabled={open} />
        </TabsContent>
        <TabsContent value="docs">{clientId && <SharedDocs clientId={clientId} />}</TabsContent>
        {canPrescribe && (
          <TabsContent value="rx">
            <PrescriptionForm sessionId={sessionId} />
          </TabsContent>
        )}
      </Tabs>
    </Drawer>
  );
}

function Notes({ sessionId, enabled }: { sessionId: string; enabled: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["notes", sessionId],
    queryFn: () => api.get<{ body: string }>(`/sessions/${sessionId}/notes`),
    enabled,
  });
  const [body, setBody] = React.useState("");
  React.useEffect(() => {
    if (q.data) setBody(q.data.body);
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => api.put(`/sessions/${sessionId}/notes`, { body }),
    onSuccess: () => toast({ title: t("common.saved"), tone: "success" }),
  });
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-sm text-ink-muted">
        <Lock className="h-4 w-4" aria-hidden />
        {t("session.notesHint")}
      </p>
      <Textarea
        rows={14}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        aria-label={t("session.notes")}
      />
      <Button block onClick={() => save.mutate()} loading={save.isPending} disabled={!body.trim()}>
        {t("common.save")}
      </Button>
    </div>
  );
}

function SharedDocs({ clientId }: { clientId: string }) {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ["client-docs", clientId],
    queryFn: () =>
      api.get<{ id: string; kind: string; fileName: string; createdAt: string }[]>(
        `/pro/clients/${clientId}/documents`,
      ),
  });
  const open = async (id: string) => {
    const w = window.open("", "_blank");
    const { url } = await api.get<{ url: string }>(`/documents/${id}/url`);
    if (w) w.location.href = url;
  };
  if (q.isLoading) return <Skeleton className="h-16" />;
  if (q.isError && !q.data) return <LoadError headingLevel={3} onRetry={q.refetch} />;
  if (!q.data?.length) return <p className="text-ink-muted">{t("docs.noShared")}</p>;
  return (
    <ul className="divide-y divide-line">
      {q.data.map((d) => (
        <li key={d.id} className="flex items-center justify-between gap-2 py-2">
          <span className="flex min-w-0 items-center gap-2">
            <FileText className="h-4 w-4 shrink-0 text-teal" aria-hidden />
            <span className="truncate">{d.fileName}</span>
            <span className="text-xs text-ink-muted">{t(`docs.kinds.${d.kind}`)}</span>
          </span>
          <Button size="sm" variant="secondary" onClick={() => void open(d.id)}>
            {t("docs.view")}
          </Button>
        </li>
      ))}
    </ul>
  );
}

interface Item {
  medicine: string;
  dose: string;
  frequency: string;
  durationDays: number;
}

function PrescriptionForm({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [items, setItems] = React.useState<Item[]>([
    { medicine: "", dose: "", frequency: "", durationDays: 30 },
  ]);
  const [notes, setNotes] = React.useState("");
  const existing = useQuery({
    queryKey: ["rx", sessionId],
    queryFn: () =>
      api.get<{ id: string; status: string; items: Item[] }[]>(`/pro/sessions/${sessionId}/prescriptions`),
  });
  const issue = useMutation({
    mutationFn: () => api.post("/prescriptions", { sessionId, items, notes: notes || undefined }),
    onSuccess: () => {
      toast({ title: t("rx.issued"), tone: "success" });
      setItems([{ medicine: "", dose: "", frequency: "", durationDays: 30 }]);
      setNotes("");
      void qc.invalidateQueries({ queryKey: ["rx", sessionId] });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const valid = items.every(
    (i) => i.medicine.trim().length >= 2 && i.dose && i.frequency && i.durationDays > 0,
  );
  return (
    <div className="space-y-3">
      <Alert tone="info">{t("rx.notEditable")}</Alert>
      {existing.data?.map((rx) => (
        <p key={rx.id} className="text-sm text-ink-muted">
          ✓ {rx.items.map((i) => i.medicine).join(", ")} ({rx.status})
        </p>
      ))}
      {items.map((it, i) => (
        <div key={i} className="space-y-2 rounded-card border border-line p-3">
          <Field label={t("rx.medicine")}>
            <Input
              value={it.medicine}
              onChange={(e) =>
                setItems(items.map((x, j) => (j === i ? { ...x, medicine: e.target.value } : x)))
              }
            />
          </Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label={t("rx.dose")}>
              <Input
                value={it.dose}
                onChange={(e) =>
                  setItems(items.map((x, j) => (j === i ? { ...x, dose: e.target.value } : x)))
                }
              />
            </Field>
            <Field label={t("rx.frequency")}>
              <Input
                value={it.frequency}
                onChange={(e) =>
                  setItems(items.map((x, j) => (j === i ? { ...x, frequency: e.target.value } : x)))
                }
              />
            </Field>
            <Field label={t("rx.durationDays")}>
              <Input
                type="number"
                min={1}
                max={365}
                value={it.durationDays}
                onChange={(e) =>
                  setItems(
                    items.map((x, j) => (j === i ? { ...x, durationDays: Number(e.target.value) } : x)),
                  )
                }
              />
            </Field>
          </div>
          {items.length > 1 && (
            <Button size="sm" variant="ghost" onClick={() => setItems(items.filter((_, j) => j !== i))}>
              <Trash2 className="h-4 w-4" aria-hidden />
              {t("common.remove")}
            </Button>
          )}
        </div>
      ))}
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setItems([...items, { medicine: "", dose: "", frequency: "", durationDays: 30 }])}
      >
        <Plus className="h-4 w-4" aria-hidden />
        {t("rx.addItem")}
      </Button>
      <Field label={t("rx.notes")}>
        <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <Button block disabled={!valid} loading={issue.isPending} onClick={() => issue.mutate()}>
        {t("rx.issue")}
      </Button>
    </div>
  );
}
