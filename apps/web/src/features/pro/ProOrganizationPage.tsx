// Organizations in the professional portal: invitations from organizations (accept, decline, leave), and the
// professional's own organization: start it, fill in its details and payout account, upload documents that
// show it is legal, and send it for review. Once approved it is run from the /org area.
import {
  CLIENT_UPLOAD_TYPES,
  LANGUAGE_CODES,
  MAX_UPLOAD_BYTES,
  ORG_DOCUMENT_KINDS,
  fmtFileSize,
  type OrgDocumentKind,
  type OrgMissing,
  type OrganizationDto,
  type ProOrgMembershipDto,
} from "@healconnect/shared";
import {
  Alert,
  Button,
  ConfirmDialog,
  Field,
  FilterChips,
  Input,
  PhoneInput,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Building2,
  Eye,
  FileText,
  Landmark,
  Mail,
  Send,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { LoadError } from "../../components/Query";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
import { useOpenSigned } from "../../lib/openSigned";
import { useSeo } from "../../lib/seo";
import { uploadWithProgress } from "../../lib/upload";
import { useUnsavedChanges } from "../../lib/useUnsavedChanges";
import { useAuth } from "../auth/auth-context";
import { orgKeys, useMyOrgMemberships, useShiftSummary } from "../org/api";
import { ProHeaderBar, ProPanel } from "./ProLayout";

const ORG_KEY = ["org-application"];
const EDITABLE = ["DRAFT", "NEEDS_INFO", "REJECTED"];
const DESCRIPTION_MIN = 50;

export function useOrgApplication() {
  return useQuery({
    queryKey: ORG_KEY,
    queryFn: () => api.get<OrganizationDto | null>("/org/application"),
  });
}

export default function ProOrganizationPage() {
  const { t } = useTranslation();
  useSeo(t("org.title"));
  const q = useOrgApplication();
  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.isError && q.data === undefined) return <LoadError headingLevel={1} onRetry={q.refetch} />;
  return (
    <div className="space-y-6">
      <ProHeaderBar
        title={q.data ? q.data.name : t("org.title")}
        description={q.data ? undefined : t("org.subtitle")}
        actions={
          q.data ? (
            <>
              <StatusBadge family="professional" status={q.data.status} t={t} />
              {(q.data.status === "APPROVED" || q.data.status === "SUSPENDED") && (
                <Button asChild size="sm" className="rounded-full">
                  <Link to="/org">
                    {t("orgArea.open")}
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                </Button>
              )}
            </>
          ) : undefined
        }
      />
      <MyMemberships />
      {q.data ? <OrgApplication org={q.data} /> : <StartOrg />}
    </div>
  );
}

// ---------- Organizations I work for ----------

function MyMemberships() {
  const { t } = useTranslation();
  const q = useMyOrgMemberships();
  const rows = q.data ?? [];
  if (rows.length === 0) return null;
  const invites = rows.filter((m) => m.status === "INVITED");
  const active = rows.filter((m) => m.status === "ACTIVE");
  return (
    <>
      {invites.length > 0 && (
        <ProPanel title={t("orgMember.invitations")} icon={Mail}>
          <ul className="space-y-4">
            {invites.map((m) => (
              <MembershipRow key={m.id} m={m} />
            ))}
          </ul>
        </ProPanel>
      )}
      {active.length > 0 && (
        <ProPanel title={t("orgMember.memberOf")} icon={Users}>
          <ul className="space-y-4">
            {active.map((m) => (
              <MembershipRow key={m.id} m={m} />
            ))}
          </ul>
        </ProPanel>
      )}
    </>
  );
}

function MembershipRow({ m }: { m: ProOrgMembershipDto }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const { user, refreshMe } = useAuth();
  const [leaving, setLeaving] = React.useState(false);
  const shiftSummary = useShiftSummary();
  const act = useMutation({
    mutationFn: (action: "accept" | "decline" | "leave") =>
      api.post<ProOrgMembershipDto[]>(`/pro/organizations/${m.id}/${action}`),
    onSuccess: async (next, action) => {
      qc.setQueryData(orgKeys.mine, next);
      setLeaving(false);
      toast({ title: t(`orgMember.done.${action}`, { name: m.organization.name }), tone: "success" });
      if (user?.organization?.id === m.organization.id) await refreshMe();
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  return (
    <li className="flex flex-col gap-3 border border-line p-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className="font-semibold text-navy">{m.organization.name}</p>
        {m.organization.description && (
          <p className="mt-1 line-clamp-3 text-sm text-ink-muted">{m.organization.description}</p>
        )}
        {m.organization.languages.length > 0 && (
          <p className="mt-1 text-xs text-ink-muted">
            {m.organization.languages.map((l) => t(`languages.${l}`)).join(", ")}
          </p>
        )}
        {m.status === "INVITED" && <p className="mt-2 text-xs text-ink-muted">{t("orgMember.inviteNote")}</p>}
        {m.status === "ACTIVE" && (
          <p className="mt-2 text-sm text-ink">
            <span className="font-medium">{t("orgMember.yourShifts")}</span>{" "}
            {m.shifts.length ? shiftSummary(m.shifts) : t("orgMember.noShiftsYet")}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {m.status === "INVITED" ? (
          <>
            <Button
              size="sm"
              className="rounded-full"
              loading={act.isPending && act.variables === "accept"}
              disabled={act.isPending}
              onClick={() => act.mutate("accept")}
            >
              {t("orgMember.accept")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              className="rounded-full"
              loading={act.isPending && act.variables === "decline"}
              disabled={act.isPending}
              onClick={() => act.mutate("decline")}
            >
              {t("orgMember.decline")}
            </Button>
          </>
        ) : (
          <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setLeaving(true)}>
            {t("orgMember.leave")}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={leaving}
        onOpenChange={(o) => {
          if (!o) setLeaving(false);
        }}
        title={t("orgMember.leaveTitle", { name: m.organization.name })}
        description={t("orgMember.leaveBody")}
        confirmLabel={t("orgMember.leave")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        tone="danger"
        loading={act.isPending}
        onConfirm={() => act.mutate("leave")}
      />
    </li>
  );
}

// ---------- No organization yet ----------

function StartOrg() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [name, setName] = React.useState("");
  const [touched, setTouched] = React.useState(false);
  const start = useMutation({
    mutationFn: () => api.post<OrganizationDto>("/org/application", { name: name.trim() }),
    onSuccess: (org) => qc.setQueryData(ORG_KEY, org),
  });
  const nameError = touched && name.trim().length < 3 ? t("org.nameRule") : undefined;
  return (
    <ProPanel title={t("org.startTitle")} icon={Building2}>
      <div className="grid gap-6 lg:grid-cols-[1fr_minmax(0,380px)]">
        <div className="space-y-3 text-sm text-ink">
          <p>{t("org.startBody")}</p>
          <ul className="list-disc space-y-1.5 ps-5 text-ink-muted">
            <li>{t("org.startPoint1")}</li>
            <li>{t("org.startPoint2")}</li>
            <li>{t("org.startPoint3")}</li>
            <li>{t("org.startPoint4")}</li>
          </ul>
        </div>
        <form
          className="space-y-3"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setTouched(true);
            if (name.trim().length >= 3) start.mutate();
          }}
        >
          <Field label={t("org.name")} hint={t("org.nameHint")} error={nameError}>
            <Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          </Field>
          {start.isError && (
            <Alert tone="danger" className="text-sm">
              {apiErrorMessage(t, start.error)}
            </Alert>
          )}
          <Button type="submit" loading={start.isPending} className="w-full rounded-full">
            {t("org.start")}
          </Button>
        </form>
      </div>
    </ProPanel>
  );
}

// ---------- Application ----------

interface Draft {
  name: string;
  description: string;
  languages: string[];
  phone: string;
  email: string;
  // Payout: only sent when the owner enters a (new) account number
  payoutMethod: "BANK" | "TELEBIRR";
  accountName: string;
  accountNumber: string;
  bankName: string;
}

const toDraft = (o: OrganizationDto): Draft => ({
  name: o.name,
  description: o.description ?? "",
  languages: o.languages,
  phone: o.phone ?? "",
  email: o.email ?? "",
  payoutMethod: o.payout?.method ?? "TELEBIRR",
  accountName: o.payout?.accountName ?? "",
  accountNumber: "",
  bankName: o.payout?.bankName ?? "",
});

function sameDraft(a: Draft, b: Draft) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function OrgApplication({ org }: { org: OrganizationDto }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const editable = EDITABLE.includes(org.status);
  const approved = org.status === "APPROVED";
  // After approval the checked parts (name, payout account) need the HealConnect team
  const canEditAbout = editable || approved;
  const canEditChecked = editable;

  const [saved, setSaved] = React.useState(() => toDraft(org));
  const [d, setD] = React.useState(saved);
  // When the server copy changes (saved here, or refreshed after a file upload), take it over only where
  // nothing was typed since the last save, so an upload never wipes unsaved text
  const serverKey = JSON.stringify(toDraft(org));
  const savedRef = React.useRef(saved);
  React.useEffect(() => {
    const next = JSON.parse(serverKey) as Draft;
    const prev = savedRef.current;
    savedRef.current = next;
    setSaved(next);
    setD((cur) => (sameDraft(cur, prev) ? next : cur));
  }, [serverKey]);
  const dirty = !sameDraft(d, saved);
  const leaveDialog = useUnsavedChanges(dirty);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  // Field rules checked here so the owner sees them before saving
  const [showErrors, setShowErrors] = React.useState(false);
  const errors: Partial<Record<keyof Draft, string>> = {};
  if (d.name.trim().length < 3) errors.name = t("org.nameRule");
  if (d.description.trim() && d.description.trim().length < DESCRIPTION_MIN)
    errors.description = t("org.descriptionRule", {
      min: DESCRIPTION_MIN,
      chars: d.description.trim().length,
    });
  if (d.email.trim() && !/^\S+@\S+\.\S+$/.test(d.email.trim())) errors.email = t("validation.email");
  if (d.phone.trim() && !/^\+?[0-9 ]{7,20}$/.test(d.phone.trim())) errors.phone = t("validation.phone");
  const payoutChanged =
    d.accountNumber.trim() !== "" ||
    d.payoutMethod !== saved.payoutMethod ||
    d.accountName !== saved.accountName ||
    d.bankName !== saved.bankName;
  if (payoutChanged) {
    if (d.accountName.trim().length < 2) errors.accountName = t("validation.required");
    if (d.accountNumber.trim().length < 4) errors.accountNumber = t("org.accountNumberRule");
  }
  const hasErrors = Object.keys(errors).length > 0;

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {};
      if (canEditChecked && d.name.trim() !== saved.name) body.name = d.name.trim();
      if (d.description.trim() !== saved.description) body.description = d.description.trim();
      if (JSON.stringify(d.languages) !== JSON.stringify(saved.languages)) body.languages = d.languages;
      if (d.phone.trim() !== saved.phone) body.phone = d.phone.trim();
      if (d.email.trim() !== saved.email) body.email = d.email.trim();
      if (canEditChecked && payoutChanged)
        body.payout = {
          method: d.payoutMethod,
          accountName: d.accountName.trim(),
          accountNumber: d.accountNumber.trim(),
          ...(d.payoutMethod === "BANK" && d.bankName.trim() ? { bankName: d.bankName.trim() } : {}),
        };
      return api.put<OrganizationDto>("/org/application", body);
    },
    onSuccess: (next) => {
      setD(toDraft(next));
      qc.setQueryData(ORG_KEY, next);
      setShowErrors(false);
      toast({ title: t("org.saved"), tone: "success" });
    },
  });
  const onSave = () => {
    setShowErrors(true);
    if (!hasErrors) save.mutate();
  };
  const err = (k: keyof Draft) => (showErrors ? errors[k] : undefined);

  return (
    <>
      <StatusNote org={org} />

      <ProPanel title={t("org.about")} icon={Building2}>
        <div className="grid gap-4 md:grid-cols-2">
          <Field
            label={t("org.name")}
            error={err("name")}
            hint={approved ? t("org.lockedAfterApproval") : undefined}
            className="md:col-span-2"
          >
            <Input
              value={d.name}
              maxLength={120}
              disabled={!canEditChecked}
              onChange={(e) => set("name", e.target.value)}
            />
          </Field>
          <Field
            label={t("org.description")}
            hint={t("org.descriptionHint", { chars: d.description.trim().length, min: DESCRIPTION_MIN })}
            error={err("description")}
            className="md:col-span-2"
          >
            <Textarea
              rows={5}
              maxLength={1500}
              value={d.description}
              disabled={!canEditAbout}
              onChange={(e) => set("description", e.target.value)}
            />
          </Field>
          <fieldset className="md:col-span-2" disabled={!canEditAbout}>
            <legend className="hc-label mb-2">{t("org.languages")}</legend>
            <FilterChips
              label={t("org.languages")}
              selected={d.languages}
              onToggle={(v) =>
                canEditAbout &&
                set(
                  "languages",
                  d.languages.includes(v) ? d.languages.filter((x) => x !== v) : [...d.languages, v],
                )
              }
              options={LANGUAGE_CODES.map((v) => ({ value: v, label: t(`languages.${v}`) }))}
            />
          </fieldset>
          <Field label={t("org.phone")} hint={t("org.phoneHint")} error={err("phone")}>
            <PhoneInput value={d.phone} disabled={!canEditAbout} onValueChange={(v) => set("phone", v)} />
          </Field>
          <Field label={t("org.email")} error={err("email")}>
            <Input
              type="email"
              autoComplete="email"
              value={d.email}
              disabled={!canEditAbout}
              onChange={(e) => set("email", e.target.value)}
            />
          </Field>
        </div>
      </ProPanel>

      <ProPanel title={t("org.payoutTitle")} icon={Landmark}>
        <p className="mb-4 text-sm text-ink-muted">
          {approved ? t("org.payoutLocked") : t("org.payoutHint")}
        </p>
        {org.payout && (
          <p className="mb-4 text-sm text-ink">
            {t("org.payoutCurrent", {
              method: t(`org.method.${org.payout.method}`),
              name: org.payout.accountName,
              number: org.payout.accountNumberMasked,
            })}
          </p>
        )}
        {canEditChecked && (
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={t("pro.payoutMethod")}>
              <Select
                value={d.payoutMethod}
                onChange={(e) => set("payoutMethod", e.target.value as Draft["payoutMethod"])}
              >
                <option value="TELEBIRR">{t("org.method.TELEBIRR")}</option>
                <option value="BANK">{t("org.method.BANK")}</option>
              </Select>
            </Field>
            {d.payoutMethod === "BANK" && (
              <Field label={t("pro.bank")} optionalLabel={t("common.optional")}>
                <Input value={d.bankName} maxLength={80} onChange={(e) => set("bankName", e.target.value)} />
              </Field>
            )}
            <Field label={t("org.accountName")} error={err("accountName")}>
              <Input
                value={d.accountName}
                maxLength={100}
                onChange={(e) => set("accountName", e.target.value)}
              />
            </Field>
            <Field
              label={d.payoutMethod === "TELEBIRR" ? t("pro.telebirrNumber") : t("pro.accountNumber")}
              hint={org.payout ? t("org.accountNumberReplace") : undefined}
              error={err("accountNumber")}
            >
              <Input
                value={d.accountNumber}
                inputMode="numeric"
                autoComplete="off"
                maxLength={40}
                onChange={(e) => set("accountNumber", e.target.value)}
              />
            </Field>
          </div>
        )}
      </ProPanel>

      {(canEditAbout || dirty) && (
        <div className="flex flex-col gap-3 border border-line bg-surface p-4 shadow-soft sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink-muted" aria-live="polite">
            {dirty ? t("org.unsaved") : t("org.allSaved")}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            {save.isError && (
              <p role="alert" className="text-sm text-danger sm:self-center">
                {apiErrorMessage(t, save.error)}
              </p>
            )}
            <Button
              variant="secondary"
              className="rounded-full"
              disabled={!dirty}
              loading={save.isPending}
              onClick={onSave}
            >
              {t("common.save")}
            </Button>
          </div>
        </div>
      )}

      <OrgDocuments org={org} />

      {editable && <SubmitPanel org={org} dirty={dirty} />}
      {leaveDialog}
    </>
  );
}

function StatusNote({ org }: { org: OrganizationDto }) {
  const { t } = useTranslation();
  switch (org.status) {
    case "DRAFT":
      return <Alert tone="info">{t("org.note.DRAFT")}</Alert>;
    case "PENDING_REVIEW":
      return (
        <Alert tone="info" title={t("org.note.PENDING_REVIEW_title")}>
          {t("org.note.PENDING_REVIEW")}
        </Alert>
      );
    case "NEEDS_INFO":
      return (
        <Alert tone="warning" title={t("org.note.NEEDS_INFO_title")}>
          <p>{t("org.note.NEEDS_INFO")}</p>
          {org.reviewNote && <p className="mt-1 font-medium">“{org.reviewNote}”</p>}
        </Alert>
      );
    case "REJECTED":
      return (
        <Alert tone="danger" title={t("org.note.REJECTED_title")}>
          {org.reviewNote && <p>{t("pro.statusReason", { reason: org.reviewNote })}</p>}
          <p className="mt-1">{t("org.note.REJECTED")}</p>
        </Alert>
      );
    case "APPROVED":
      return (
        <Alert tone="success" title={t("org.note.APPROVED_title")}>
          {t("org.note.APPROVED")}
        </Alert>
      );
    case "SUSPENDED":
      return (
        <Alert tone="warning" title={t("org.note.SUSPENDED_title")}>
          {org.reviewNote && <p>{t("pro.statusReason", { reason: org.reviewNote })}</p>}
          <p className="mt-1">
            {t("org.note.SUSPENDED")}{" "}
            <Link to="/support" className="font-medium underline">
              {t("pro.contactSupport")}
            </Link>
          </p>
        </Alert>
      );
    default:
      return null;
  }
}

// ---------- Documents ----------

function OrgDocuments({ org }: { org: OrganizationDto }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const openSigned = useOpenSigned();
  const editable = EDITABLE.includes(org.status);
  const canAdd = editable || org.status === "APPROVED";
  // Which documents HealConnect asks for; the admin lists them in Settings (stage O7)
  const suggestions = useQuery({
    queryKey: ["org-document-suggestions"],
    queryFn: () => api.get<{ items: string[] }>("/org/document-suggestions"),
    staleTime: 10 * 60_000,
  });
  const [kind, setKind] = React.useState<OrgDocumentKind>("ORG_LICENSE");
  const [busy, setBusy] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [fileError, setFileError] = React.useState<string>();
  const [del, setDel] = React.useState<OrganizationDto["documents"][number] | null>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const hintId = React.useId();
  const refresh = () => qc.invalidateQueries({ queryKey: ORG_KEY });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/org/application/documents/${id}`),
    onSuccess: async () => {
      setDel(null);
      await refresh();
      toast({ title: t("org.fileRemoved"), tone: "success" });
    },
  });

  const upload = async (file: File) => {
    if (busy) return;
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
      await uploadWithProgress("/org/application/documents", form, setProgress);
      await refresh();
      toast({ title: t("org.fileAdded"), tone: "success" });
    } catch (e) {
      setFileError(apiErrorMessage(t, e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ProPanel title={t("org.documents")} icon={FileText}>
      <p className="mb-4 text-sm text-ink-muted">{t("org.documentsHint")}</p>
      {suggestions.data && suggestions.data.items.length > 0 && (
        <div className="mb-4 border border-line bg-page/70 px-4 py-3 text-sm">
          <p className="font-medium text-navy">{t("org.suggestedDocuments")}</p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-ink">
            {suggestions.data.items.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </div>
      )}
      {org.documents.length === 0 ? (
        <p className="mb-4 text-sm text-ink-muted">{t("org.noDocuments")}</p>
      ) : (
        <ul className="mb-4 divide-y divide-line border border-line">
          {org.documents.map((doc) => (
            <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <span className="flex min-w-0 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-teal" aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-navy">{doc.fileName}</span>
                  <span className="block text-xs text-ink-muted">{t(`org.kinds.${doc.kind}`)}</span>
                </span>
              </span>
              <span className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="secondary"
                  className="rounded-full"
                  onClick={() => void openSigned(`/org/application/documents/${doc.id}/url`)}
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden />
                  {t("docs.view")}
                </Button>
                {editable && (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`${t("common.remove")} ${doc.fileName}`}
                    onClick={() => setDel(doc)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {canAdd && (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,240px)_auto] sm:items-end">
          <Field label={t("org.fileKind")}>
            <Select value={kind} onChange={(e) => setKind(e.target.value as OrgDocumentKind)}>
              {ORG_DOCUMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`org.kinds.${k}`)}
                </option>
              ))}
            </Select>
          </Field>
          <div>
            <Button
              variant="secondary"
              className="rounded-full"
              loading={busy}
              aria-describedby={hintId}
              onClick={() => input.current?.click()}
            >
              <Upload className="h-4 w-4" aria-hidden />
              {t("org.addFile")}
            </Button>
          </div>
          <p id={hintId} className="text-xs text-ink-muted sm:col-span-2">
            {t("pro.fileHint")}
          </p>
          <input
            ref={input}
            type="file"
            accept={CLIENT_UPLOAD_TYPES.join(",")}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void upload(f);
            }}
          />
          {busy && (
            <p className="text-xs text-ink-muted sm:col-span-2" role="status">
              {t("docs.uploading", { percent: progress })}
            </p>
          )}
          {fileError && (
            <Alert tone="danger" className="text-sm sm:col-span-2">
              {fileError}
            </Alert>
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => {
          if (!o) {
            setDel(null);
            remove.reset();
          }
        }}
        title={t("org.removeFileTitle")}
        description={t("org.removeFileBody", { file: del?.fileName ?? "" })}
        confirmLabel={t("common.remove")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        tone="danger"
        loading={remove.isPending}
        error={remove.isError ? apiErrorMessage(t, remove.error) : null}
        onConfirm={() => del && remove.mutate(del.id)}
      />
    </ProPanel>
  );
}

// ---------- Send for review ----------

function SubmitPanel({ org, dirty }: { org: OrganizationDto; dirty: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [ask, setAsk] = React.useState(false);
  const submit = useMutation({
    mutationFn: () => api.post<OrganizationDto>("/org/application/submit"),
    onSuccess: (next) => {
      setAsk(false);
      qc.setQueryData(ORG_KEY, next);
    },
  });
  const missing = org.missing;
  const ready = missing.length === 0 && !dirty;
  return (
    <ProPanel title={t("org.submitTitle")} icon={Send}>
      {missing.length > 0 ? (
        <div className="mb-4 text-sm">
          <p className="font-medium text-navy">{t("pro.missingTitle")}</p>
          <ul className="mt-1 list-disc ps-5 text-ink-muted">
            {missing.map((m: OrgMissing) => (
              <li key={m}>{t(`org.missing.${m}`)}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mb-4 text-sm text-ink-muted">{dirty ? t("org.saveFirst") : t("org.submitReady")}</p>
      )}
      <Button className="rounded-full" disabled={!ready} onClick={() => setAsk(true)}>
        <Send className="h-4 w-4" aria-hidden />
        {t("org.submit")}
      </Button>
      <ConfirmDialog
        open={ask}
        onOpenChange={(o) => {
          if (!o) {
            setAsk(false);
            submit.reset();
          }
        }}
        title={t("org.submitConfirmTitle")}
        description={t("org.submitConfirmBody")}
        confirmLabel={t("org.submit")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        loading={submit.isPending}
        error={submit.isError ? apiErrorMessage(t, submit.error) : null}
        onConfirm={() => submit.mutate()}
      />
    </ProPanel>
  );
}

/**
 * Dashboard shortcut for phones, where the organization page is not on the tab bar. An open invitation from an
 * organization is shown on every screen size, so it is not missed.
 */
export function OrgDashboardCard() {
  const { t } = useTranslation();
  const q = useOrgApplication();
  const mine = useMyOrgMemberships();
  const invite = mine.data?.find((m) => m.status === "INVITED");
  if (invite)
    return (
      <Link
        to="/pro/organization"
        className="flex min-h-touch items-center justify-between gap-3 border border-teal/40 bg-teal-soft px-4 py-3 shadow-soft hover:border-teal"
      >
        <span className="flex min-w-0 items-center gap-3">
          <Mail className="h-5 w-5 shrink-0 text-teal" aria-hidden />
          <span className="min-w-0 text-sm font-semibold text-navy">
            {t("orgMember.inviteCard", { name: invite.organization.name })}
          </span>
        </span>
        <ArrowRight className="h-4 w-4 shrink-0 text-teal" aria-hidden />
      </Link>
    );
  if (q.isLoading || q.isError) return null;
  return (
    <Link
      to="/pro/organization"
      className="flex min-h-touch items-center justify-between gap-3 border border-line bg-surface px-4 py-3 shadow-soft hover:border-teal lg:hidden"
    >
      <span className="flex min-w-0 items-center gap-3">
        <Building2 className="h-5 w-5 shrink-0 text-teal" aria-hidden />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-navy">
            {q.data ? q.data.name : t("org.startTitle")}
          </span>
          {!q.data && <span className="block text-xs text-ink-muted">{t("org.cardHint")}</span>}
        </span>
      </span>
      {q.data && <StatusBadge family="professional" status={q.data.status} t={t} />}
    </Link>
  );
}
