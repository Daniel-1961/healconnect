// Self-help CMS (FR-27, Prompt 19): articles and short videos in en/am/om.
// Publishing needs an approved professional as reviewer.
import type { Paginated, ProfessionalCardDto } from "@healconnect/shared";
import { Badge, Button, Dialog, Field, Input, Select, Textarea, useToast } from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { DataTable } from "../components/DataTable";
import { api } from "../lib/api";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const CATEGORIES = ["anxiety", "depression", "stress", "sleep", "relationships", "grief"] as const;

interface ContentRow {
  id: string;
  slug: string;
  locale: "en" | "am" | "om";
  kind: "ARTICLE" | "VIDEO";
  title: string;
  category: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  translationGroup: string;
  reviewer: string | null;
  updatedAt: string;
}

interface ArticleForm {
  locale: "en" | "am" | "om";
  slug: string;
  kind: "ARTICLE" | "VIDEO";
  title: string;
  summary: string;
  coverUrl: string;
  videoUrl: string;
  body: string;
  category: (typeof CATEGORIES)[number];
  reviewedByProfessionalId: string;
}

const empty: ArticleForm = {
  locale: "en",
  slug: "",
  kind: "ARTICLE",
  title: "",
  summary: "",
  coverUrl: "",
  videoUrl: "",
  body: "",
  category: "anxiety",
  reviewedByProfessionalId: "",
};

export default function ContentPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = React.useState<{
    id?: string;
    translationOf?: string;
    form: ArticleForm;
  } | null>(null);
  const q = useQuery({ queryKey: ["admin-content"], queryFn: () => api.get<ContentRow[]>("/admin/content") });
  const status = useMutation({
    mutationFn: (p: { id: string; status: ContentRow["status"] }) =>
      api.post(`/admin/content/${p.id}/status`, { status: p.status }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin-content"] }),
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  const open = async (r: ContentRow) => {
    const a = await api.get<
      ArticleForm & {
        summary: string | null;
        coverUrl: string | null;
        videoUrl: string | null;
        reviewedByProfessionalId: string | null;
      }
    >(`/admin/content/${r.id}`);
    setEditing({
      id: r.id,
      form: {
        ...empty,
        ...a,
        summary: a.summary ?? "",
        coverUrl: a.coverUrl ?? "",
        videoUrl: a.videoUrl ?? "",
        reviewedByProfessionalId: a.reviewedByProfessionalId ?? "",
      },
    });
  };
  const translate = (r: ContentRow) => {
    const have = q.data?.filter((x) => x.translationGroup === r.translationGroup).map((x) => x.locale) ?? [];
    const locale = (["en", "am", "om"] as const).find((l) => !have.includes(l));
    if (!locale) return;
    setEditing({
      translationOf: r.id,
      form: {
        ...empty,
        locale,
        category: r.category as ArticleForm["category"],
        kind: r.kind,
        slug: `${r.slug}-${locale}`,
      },
    });
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-navy">{t("cms.title")}</h1>
        <Button onClick={() => setEditing({ form: empty })}>
          <Plus className="h-4 w-4" aria-hidden />
          {t("cms.new")}
        </Button>
      </div>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.isError}
        onRetry={() => void q.refetch()}
        emptyTitle={t("cms.none")}
        onRowClick={(r) => void open(r)}
        columns={[
          {
            key: "title",
            header: t("cms.titleField"),
            render: (r) => <span className="font-medium">{r.title}</span>,
          },
          { key: "lang", header: t("cms.language"), render: (r) => r.locale.toUpperCase() },
          { key: "cat", header: t("cms.category"), render: (r) => t(`selfHelp.cat.${r.category}`) },
          {
            key: "reviewer",
            header: t("cms.reviewer"),
            render: (r) => r.reviewer ?? <span className="text-warning">{t("cms.noReviewer")}</span>,
          },
          {
            key: "status",
            header: t("admin.status"),
            render: (r) => (
              <Badge
                tone={r.status === "PUBLISHED" ? "success" : r.status === "DRAFT" ? "warning" : "neutral"}
              >
                {t(`cms.status.${r.status}`)}
              </Badge>
            ),
          },
          {
            key: "actions",
            header: t("admin.actions"),
            render: (r) => (
              <div className="flex flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
                {r.status !== "PUBLISHED" ? (
                  <Button size="sm" onClick={() => status.mutate({ id: r.id, status: "PUBLISHED" })}>
                    {t("cms.publish")}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => status.mutate({ id: r.id, status: "DRAFT" })}
                  >
                    {t("cms.unpublish")}
                  </Button>
                )}
                {(q.data?.filter((x) => x.translationGroup === r.translationGroup).length ?? 3) < 3 && (
                  <Button size="sm" variant="ghost" onClick={() => translate(r)}>
                    {t("cms.addTranslation")}
                  </Button>
                )}
              </div>
            ),
          },
        ]}
      />
      {editing && <Editor {...editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Editor({
  id,
  translationOf,
  form: initial,
  onClose,
}: {
  id?: string;
  translationOf?: string;
  form: ArticleForm;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = React.useState(initial);
  const set = (p: Partial<ArticleForm>) => setForm({ ...form, ...p });
  // Reviewers: approved professionals (public search)
  const pros = useQuery({
    queryKey: ["cms-reviewers"],
    queryFn: () =>
      api.get<Paginated<ProfessionalCardDto>>("/professionals", { pageSize: 50, sort: "rating" }),
    staleTime: 300_000,
  });
  const save = useMutation({
    mutationFn: () => {
      const body = {
        ...form,
        summary: form.summary || null,
        coverUrl: form.coverUrl || null,
        videoUrl: form.videoUrl || null,
        reviewedByProfessionalId: form.reviewedByProfessionalId || null,
      };
      if (id) {
        const { locale: _l, ...patch } = body;
        return api.patch(`/admin/content/${id}`, patch);
      }
      return api.post("/admin/content", { ...body, translationOf });
    },
    onSuccess: () => {
      toast({ title: t("common.saved"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["admin-content"] });
      onClose();
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  const slugify = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 80);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={id ? t("cms.edit") : translationOf ? t("cms.addTranslation") : t("cms.new")}
      closeLabel={t("common.close")}
      className="sm:max-w-3xl"
    >
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-2">
          <Field label={t("cms.language")}>
            <Select
              value={form.locale}
              disabled={!!id || !!translationOf}
              onChange={(e) => set({ locale: e.target.value as ArticleForm["locale"] })}
            >
              <option value="en">English</option>
              <option value="am">አማርኛ</option>
              <option value="om">Afaan Oromoo</option>
            </Select>
          </Field>
          <Field label={t("cms.category")}>
            <Select
              value={form.category}
              onChange={(e) => set({ category: e.target.value as ArticleForm["category"] })}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`selfHelp.cat.${c}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("cms.kind")}>
            <Select value={form.kind} onChange={(e) => set({ kind: e.target.value as ArticleForm["kind"] })}>
              <option value="ARTICLE">{t("cms.article")}</option>
              <option value="VIDEO">{t("selfHelp.video")}</option>
            </Select>
          </Field>
        </div>
        <Field label={t("cms.titleField")}>
          <Input
            value={form.title}
            maxLength={140}
            onChange={(e) =>
              set({ title: e.target.value, slug: form.slug || id ? form.slug : slugify(e.target.value) })
            }
          />
        </Field>
        <Field label={t("cms.slug")}>
          <Input value={form.slug} onChange={(e) => set({ slug: slugify(e.target.value) })} />
        </Field>
        <Field label={t("cms.summary")}>
          <Input value={form.summary} maxLength={300} onChange={(e) => set({ summary: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("cms.coverUrl")}>
            <Input type="url" value={form.coverUrl} onChange={(e) => set({ coverUrl: e.target.value })} />
          </Field>
          <Field label={t("cms.videoUrl")}>
            <Input type="url" value={form.videoUrl} onChange={(e) => set({ videoUrl: e.target.value })} />
          </Field>
        </div>
        <Field label={t("cms.body")} hint={t("cms.bodyHint")}>
          <Textarea
            rows={12}
            value={form.body}
            onChange={(e) => set({ body: e.target.value })}
            className="font-mono text-sm"
          />
        </Field>
        <Field label={t("cms.reviewer")} hint={t("cms.reviewerHint")}>
          <Select
            value={form.reviewedByProfessionalId}
            onChange={(e) => set({ reviewedByProfessionalId: e.target.value })}
          >
            <option value="">—</option>
            {pros.data?.items.map((p) => (
              <option key={p.id} value={p.id}>
                {[p.title, p.fullName].filter(Boolean).join(" ")} · {t(`types.${p.type}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Button
          block
          loading={save.isPending}
          disabled={form.title.length < 3 || form.slug.length < 3 || !form.body.trim()}
          onClick={() => save.mutate()}
        >
          {t("common.save")}
        </Button>
      </div>
    </Dialog>
  );
}
