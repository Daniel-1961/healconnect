// The client's saved self-check results: date, check, score and result in words, newest first. Only score and
// band are stored, never the answers. Each result can be deleted.
import { SELF_CHECKS } from "@healconnect/shared";
import { Button, ConfirmDialog, useToast } from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, Trash2 } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Query } from "../../components/Query";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";

interface SavedResult {
  id: string;
  tool: "PHQ9" | "GAD7";
  score: number;
  band: string;
  createdAt: string;
}

const KEY = ["self-checks"] as const;
const slugOf = (tool: SavedResult["tool"]) => (tool === "PHQ9" ? "phq9" : "gad7");

export default function CheckResultsPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const toast = useToast();
  const qc = useQueryClient();
  useSeo(t("selfHelp.results.title"));
  const q = useQuery({ queryKey: KEY, queryFn: () => api.get<SavedResult[]>("/self-checks") });
  const [deleting, setDeleting] = React.useState<SavedResult | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/self-checks/${id}`),
    onSuccess: () => {
      setDeleting(null);
      toast({ title: t("selfHelp.results.deleted"), tone: "success" });
      void qc.invalidateQueries({ queryKey: KEY });
    },
  });

  return (
    <div className="hc-container max-w-3xl space-y-6 py-8">
      <div>
        <h1 className="text-2xl font-bold text-navy">{t("selfHelp.results.title")}</h1>
        <p className="mt-1 text-ink-muted">{t("selfHelp.results.subtitle")}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button asChild variant="secondary" size="sm">
          <Link to="/self-help/check/phq9">{t("selfHelp.phq9Title")}</Link>
        </Button>
        <Button asChild variant="secondary" size="sm">
          <Link to="/self-help/check/gad7">{t("selfHelp.gad7Title")}</Link>
        </Button>
      </div>

      <Query
        q={q}
        isEmpty={(rows) => rows.length === 0}
        empty={{
          icon: ClipboardCheck,
          title: t("selfHelp.results.empty"),
          description: t("selfHelp.results.emptyBody"),
        }}
      >
        {(rows) => (
          <ul className="divide-y divide-line border border-line bg-surface shadow-soft">
            {rows.map((r) => {
              const def = SELF_CHECKS[slugOf(r.tool)];
              return (
                <li key={r.id} className="flex items-center gap-4 p-4">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="font-semibold text-navy">
                      {t(`selfHelp.${def.slug}Title`)} · {t(`selfHelp.band.${r.band}`)}
                    </p>
                    <p className="text-sm text-ink-muted">
                      {f.date(r.createdAt)} ·{" "}
                      {t("selfHelp.results.score", { score: r.score, max: def.maxScore })}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("selfHelp.results.delete")}
                    onClick={() => setDeleting(r)}
                  >
                    <Trash2 className="h-5 w-5" aria-hidden />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Query>

      <p className="text-sm text-ink-muted">{t("selfHelp.notDiagnosis")}</p>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => {
          if (!o) {
            setDeleting(null);
            remove.reset();
          }
        }}
        title={t("selfHelp.results.deleteTitle")}
        description={t("selfHelp.results.deleteBody")}
        confirmLabel={t("selfHelp.results.delete")}
        cancelLabel={t("common.back")}
        closeLabel={t("common.close")}
        tone="danger"
        loading={remove.isPending}
        error={remove.isError ? apiErrorMessage(t, remove.error) : null}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </div>
  );
}
