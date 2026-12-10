// Sponsored and reduced-fee sessions (Prompt 20): programs, apply, my requests.
import {
  Alert,
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Skeleton,
  Textarea,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HeartHandshake } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { LoadError } from "../../components/Query";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { useAuth } from "../auth/auth-context";

interface Program {
  id: string;
  name: string;
  description: string | null;
  eligibility: string | null;
  maxSessionsPerClient: number;
  subsidyPercent: number;
  sponsor: string;
}

interface MySponsorship {
  id: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  programId: string;
  programName: string;
  sponsor: string;
  subsidyPercent: number;
  sessionsUsed: number;
  maxSessions: number;
  active: boolean;
}

export default function SponsoredPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  useSeo(t("sponsor.title"), t("sponsor.subtitle"));
  const programs = useQuery({
    queryKey: ["programs"],
    queryFn: () => api.get<Program[]>("/sponsored-programs"),
  });
  const mine = useQuery({
    queryKey: ["my-sponsorships"],
    queryFn: () => api.get<MySponsorship[]>("/me/sponsorships"),
    enabled: user?.role === "CLIENT",
  });
  const [applyTo, setApplyTo] = React.useState<Program | null>(null);
  const applied = new Set(mine.data?.map((m) => m.programId));
  return (
    <div className="hc-container max-w-3xl py-8">
      <h1 className="text-2xl font-bold text-navy sm:text-3xl">{t("sponsor.title")}</h1>
      <p className="mt-2 text-ink-muted">{t("sponsor.subtitle")}</p>

      {mine.data && mine.data.length > 0 && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-navy">{t("sponsor.myRequests")}</h2>
          <ul className="mt-2 space-y-2">
            {mine.data.map((m) => (
              <li key={m.id}>
                <Card className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-navy">{m.programName}</p>
                    <p className="text-sm text-ink-muted">
                      {m.sponsor} ·{" "}
                      {m.subsidyPercent === 100
                        ? t("sponsor.free")
                        : t("sponsor.percentOff", { percent: m.subsidyPercent })}
                    </p>
                    {m.status === "APPROVED" && (
                      <p className="text-sm text-ink-muted">
                        {t("sponsor.left", { count: m.maxSessions - m.sessionsUsed })}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      tone={
                        m.status === "APPROVED" ? "success" : m.status === "PENDING" ? "warning" : "neutral"
                      }
                    >
                      {t(`sponsor.status.${m.status}`)}
                    </Badge>
                    {m.status === "APPROVED" && m.active && m.sessionsUsed < m.maxSessions && (
                      <Button asChild size="sm">
                        {/* Search shows only this programme's professionals, marked as covered (SES-13) */}
                        <Link to={`/find?program=${m.programId}`}>{t("sponsor.bookNow")}</Link>
                      </Button>
                    )}
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-navy">{t("sponsor.programs")}</h2>
        {programs.isLoading ? (
          <Skeleton className="mt-3 h-32" />
        ) : programs.isError && !programs.data ? (
          <LoadError onRetry={programs.refetch} />
        ) : !programs.data?.length ? (
          <EmptyState title={t("sponsor.noPrograms")} icon={HeartHandshake} />
        ) : (
          <ul className="mt-3 space-y-3">
            {programs.data.map((p) => (
              <li key={p.id}>
                <Card className="space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-lg font-semibold text-navy">{p.name}</p>
                      <p className="text-sm text-ink-muted">{t("sponsor.by", { name: p.sponsor })}</p>
                    </div>
                    <Badge tone="teal">
                      {p.subsidyPercent === 100
                        ? t("sponsor.free")
                        : t("sponsor.percentOff", { percent: p.subsidyPercent })}
                    </Badge>
                  </div>
                  {p.description && <p className="text-ink">{p.description}</p>}
                  {p.eligibility && (
                    <p className="text-sm text-ink-muted">
                      <span className="font-medium text-ink">{t("sponsor.whoCanApply")}:</span>{" "}
                      {p.eligibility}
                    </p>
                  )}
                  <p className="text-sm text-ink-muted">
                    {t("sponsor.upTo", { count: p.maxSessionsPerClient })}
                  </p>
                  {user?.role === "CLIENT" ? (
                    <Button disabled={applied.has(p.id)} onClick={() => setApplyTo(p)}>
                      {applied.has(p.id) ? t("sponsor.alreadyApplied") : t("sponsor.apply")}
                    </Button>
                  ) : !user ? (
                    <Button asChild variant="secondary">
                      <Link to="/login?from=/sponsored">{t("sponsor.loginToApply")}</Link>
                    </Button>
                  ) : null}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
      {applyTo && <ApplyDialog program={applyTo} onClose={() => setApplyTo(null)} />}
    </div>
  );
}

function ApplyDialog({ program, onClose }: { program: Program; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [reason, setReason] = React.useState("");
  const apply = useMutation({
    mutationFn: () => api.post(`/sponsored-programs/${program.id}/apply`, { reason }),
    onSuccess: () => {
      toast({ title: t("sponsor.sent"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["my-sponsorships"] });
      onClose();
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={program.name} closeLabel={t("common.close")}>
      <div className="space-y-3">
        <Field label={t("sponsor.reason")} hint={t("sponsor.reasonHint")}>
          <Textarea rows={5} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Alert>{t("sponsor.privacy")}</Alert>
        <Button
          block
          disabled={reason.trim().length < 10}
          loading={apply.isPending}
          onClick={() => apply.mutate()}
        >
          {t("sponsor.send")}
        </Button>
      </div>
    </Dialog>
  );
}
