// Sponsored and reduced-fee sessions (Prompt 20): programs, apply, my requests.
import {
  Alert,
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  Skeleton,
  Textarea,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, HeartHandshake, Info, Send } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { LoadError } from "../../components/Query";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { useAuth } from "../auth/auth-context";
import { useAuthModal } from "../auth/auth-modal";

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

const FULL_WIDTH = "w-full px-4 sm:px-6 lg:px-10 xl:px-14";

export default function SponsoredPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { openLogin } = useAuthModal();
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
    <div>
      {/* Full-width dark clinical header */}
      <section className="relative overflow-hidden bg-inverse text-inverse-fg">
        <svg
          viewBox="0 0 1440 220"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <polygon points="0,220 420,75 940,185 1440,50 1440,220" className="fill-teal/15" />
          <polygon points="0,220 260,145 760,210 1220,100 1440,160 1440,220" className="fill-white/5" />
        </svg>
        <div className={`relative py-10 sm:py-12 ${FULL_WIDTH}`}>
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-2xl">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold uppercase tracking-wider text-white/90">
                <HeartHandshake className="h-3.5 w-3.5 text-[#38B2AC]" aria-hidden />
                {t("sponsor.programs")}
              </span>
              <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
                {t("sponsor.title")}
              </h1>
              <p className="mt-2 text-sm text-white/80 sm:text-base">{t("sponsor.subtitle")}</p>
            </div>
            {!user && (
              <Button
                type="button"
                size="lg"
                onClick={() => openLogin({ from: "/sponsored" })}
                className="shrink-0 self-start rounded-full px-6 sm:self-end"
              >
                {t("sponsor.loginToApply")}
              </Button>
            )}
          </div>
        </div>
      </section>

      <div className={`space-y-10 py-8 sm:py-10 ${FULL_WIDTH}`}>
        {mine.data && mine.data.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-xl font-bold tracking-tight text-navy">{t("sponsor.myRequests")}</h2>
            <ul className="grid items-stretch gap-5 md:grid-cols-2 xl:grid-cols-3">
              {mine.data.map((m) => {
                const topAccent =
                  m.status === "APPROVED"
                    ? "border-t-teal"
                    : m.status === "PENDING"
                      ? "border-t-warning"
                      : "border-t-line-strong";
                const remaining = Math.max(0, m.maxSessions - m.sessionsUsed);
                const pct =
                  m.maxSessions > 0 ? Math.min(100, Math.round((m.sessionsUsed / m.maxSessions) * 100)) : 0;
                const canBook = m.status === "APPROVED" && m.active && m.sessionsUsed < m.maxSessions;
                return (
                  <li key={m.id} className="flex">
                    <article
                      className={`flex w-full flex-col justify-between border border-line border-t-4 bg-surface shadow-soft ${topAccent}`}
                    >
                      <div className="flex items-start justify-between gap-3 border-b border-line bg-page/55 px-5 py-4">
                        <div className="min-w-0">
                          <p className="truncate font-bold text-navy">{m.programName}</p>
                          <p className="mt-0.5 truncate text-xs text-ink-muted">{m.sponsor}</p>
                        </div>
                        <Badge
                          tone={
                            m.status === "APPROVED"
                              ? "success"
                              : m.status === "PENDING"
                                ? "warning"
                                : "neutral"
                          }
                          className="shrink-0"
                        >
                          {t(`sponsor.status.${m.status}`)}
                        </Badge>
                      </div>

                      <div className="flex-1 space-y-3 p-5">
                        <p className="text-sm font-semibold text-teal-dark">
                          {m.subsidyPercent === 100
                            ? t("sponsor.free")
                            : t("sponsor.percentOff", { percent: m.subsidyPercent })}
                        </p>
                        {m.status === "APPROVED" && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs text-ink-muted">
                              <span>{t("sponsor.left", { count: remaining })}</span>
                              <span className="tabular-nums">
                                {m.sessionsUsed} / {m.maxSessions}
                              </span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-page">
                              <div
                                className="h-full rounded-full bg-teal"
                                style={{ width: `${100 - pct}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {canBook && (
                        <div className="border-t border-line bg-page/30 px-5 py-3.5">
                          <Button asChild size="sm" className="w-full rounded-full">
                            {/* Search shows only this programme's professionals, marked as covered (SES-13) */}
                            <Link to={`/find?program=${m.programId}`}>
                              {t("sponsor.bookNow")}
                              <ArrowRight className="h-4 w-4" aria-hidden />
                            </Link>
                          </Button>
                        </div>
                      )}
                    </article>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <section className="space-y-4">
          <h2 className="text-xl font-bold tracking-tight text-navy">{t("sponsor.programs")}</h2>
          {programs.isLoading ? (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-56 rounded-none" />
              ))}
            </div>
          ) : programs.isError && !programs.data ? (
            <LoadError onRetry={programs.refetch} />
          ) : !programs.data?.length ? (
            <div className="border border-line bg-surface py-12 shadow-soft">
              <EmptyState title={t("sponsor.noPrograms")} icon={HeartHandshake} />
            </div>
          ) : (
            <ul className="grid items-stretch gap-6 md:grid-cols-2 xl:grid-cols-3">
              {programs.data.map((p) => {
                const isApplied = applied.has(p.id);
                return (
                  <li key={p.id} className="flex">
                    <article className="flex w-full flex-col justify-between border border-line border-t-4 border-t-teal bg-surface shadow-soft">
                      <div>
                        <div className="flex items-start justify-between gap-3 border-b border-line bg-page/55 px-5 py-4">
                          <div className="min-w-0">
                            <h3 className="text-lg font-bold leading-snug text-navy">{p.name}</h3>
                            <p className="mt-0.5 text-xs font-medium text-ink-muted">
                              {t("sponsor.by", { name: p.sponsor })}
                            </p>
                          </div>
                          <Badge tone="teal" className="shrink-0">
                            {p.subsidyPercent === 100
                              ? t("sponsor.free")
                              : t("sponsor.percentOff", { percent: p.subsidyPercent })}
                          </Badge>
                        </div>

                        <div className="space-y-3.5 p-5">
                          {p.description && (
                            <p className="text-sm leading-relaxed text-ink">{p.description}</p>
                          )}
                          {p.eligibility && (
                            <div className="border-l-2 border-l-teal bg-page/50 px-3.5 py-2.5 text-xs leading-relaxed text-ink-muted">
                              <span className="font-bold text-navy">{t("sponsor.whoCanApply")}:</span>{" "}
                              {p.eligibility}
                            </div>
                          )}
                          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                            {t("sponsor.upTo", { count: p.maxSessionsPerClient })}
                          </p>
                        </div>
                      </div>

                      {(user?.role === "CLIENT" || !user) && (
                        <div className="border-t border-line bg-page/30 px-5 py-3.5">
                          {user?.role === "CLIENT" ? (
                            <Button
                              type="button"
                              block
                              className="rounded-full"
                              variant={isApplied ? "secondary" : "primary"}
                              disabled={isApplied}
                              onClick={() => setApplyTo(p)}
                            >
                              {isApplied && <CheckCircle2 className="h-4 w-4" aria-hidden />}
                              {isApplied ? t("sponsor.alreadyApplied") : t("sponsor.apply")}
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant="secondary"
                              block
                              className="rounded-full"
                              onClick={() => openLogin({ from: "/sponsored" })}
                            >
                              {t("sponsor.loginToApply")}
                            </Button>
                          )}
                        </div>
                      )}
                    </article>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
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
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={program.name}
      closeLabel={t("common.close")}
      className="rounded-none sm:rounded-none"
    >
      <div className="space-y-4">
        <Field label={t("sponsor.reason")} hint={t("sponsor.reasonHint")}>
          <Textarea rows={4} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Alert icon={Info} className="rounded-none border-l-4 border-l-teal">
          {t("sponsor.privacy")}
        </Alert>
        <Button
          block
          size="lg"
          className="rounded-full"
          disabled={reason.trim().length < 10}
          loading={apply.isPending}
          onClick={() => apply.mutate()}
        >
          <Send className="h-4 w-4" aria-hidden />
          {t("sponsor.send")}
        </Button>
      </div>
    </Dialog>
  );
}
