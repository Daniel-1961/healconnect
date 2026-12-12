// Partner facilities (FR-23, Prompt 18).
// FacilityPortalPage: for facility admins (own facility: details, staff list, OPD hours, bookings).
// FacilitiesAdminPage: for platform admins (create, edit, activate, add facility admins).
import {
  PROFESSIONAL_TYPES,
  formatDate,
  formatTime,
  type FacilityDto,
  type OpdHoursDto,
} from "@healconnect/shared";
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  Select,
  Spinner,
  Switch,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  Globe,
  MapPin,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Stethoscope,
  Trash2,
  Users,
  Video,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { DataTable } from "../components/DataTable";
import { LoadError } from "../components/Query";
import { api } from "../lib/api";
import { errMsg } from "../lib/errors";

const weekdayName = (d: number, lng: string) =>
  new Date(Date.UTC(2024, 0, 7 + d)).toLocaleDateString(
    lng === "am" ? "am-ET" : lng === "om" ? "om-ET" : "en-US",
    { weekday: "short", timeZone: "UTC" },
  );

// ---------------- Facility admin ----------------
export function FacilityPortalPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const q = useQuery({ queryKey: ["facility-me"], queryFn: () => api.get<FacilityDto>("/facility/me") });
  if (q.isLoading) return <Spinner label={t("common.loading")} className="py-24" />;
  if (!q.data) return <LoadError headingLevel={1} onRetry={q.refetch} />;
  const f = q.data;
  const rawTab = params.get("tab");
  const activeTab = rawTab === "staff" || rawTab === "details" ? rawTab : "bookings";
  const sectionTitle =
    activeTab === "staff"
      ? t("facility.staffList")
      : activeTab === "details"
        ? t("facility.details")
        : t("facility.bookings");

  return (
    <div className="space-y-6">
      <div className="border border-line border-t-4 border-t-teal bg-surface p-5 shadow-soft sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center border border-teal/20 bg-teal/10 text-teal">
              <Building2 className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight text-navy">{f.name}</h1>
                {f.isInternational && (
                  <Badge tone="navy" icon={Globe}>
                    {t("facility.international")}
                  </Badge>
                )}
                {f.offersVideoFollowUp && (
                  <Badge tone="teal" icon={Video}>
                    {t("facility.videoFollowUp")}
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-teal" aria-hidden />
                  {f.address}, {f.city}
                </span>
                {f.phone && (
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 shrink-0 text-teal" aria-hidden />
                    {f.phone}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 border border-line bg-page/60 px-3.5 py-2">
              <Users className="h-4 w-4 text-teal" aria-hidden />
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  {t("facility.staffTab")}
                </p>
                <p className="text-sm font-bold text-navy">{f.staff.length}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 border border-line bg-page/60 px-3.5 py-2">
              <Stethoscope className="h-4 w-4 text-teal" aria-hidden />
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  {t("facility.services")}
                </p>
                <p className="text-sm font-bold text-navy">{f.services.length}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
        <h2 className="text-lg font-bold tracking-tight text-navy">{sectionTitle}</h2>
      </div>

      {activeTab === "bookings" && <FacilityBookings />}
      {activeTab === "staff" && <StaffList f={f} />}
      {activeTab === "details" && <FacilityDetails f={f} />}
    </div>
  );
}

interface FacilityBookingRow {
  id: string;
  startsAt: string;
  durationMinutes: number;
  sessionType: string;
  status: string;
  kind: string;
  client: string;
  professional: string;
}

function FacilityBookings() {
  const { t } = useTranslation();
  const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const [from, setFrom] = React.useState(today);
  const [to, setTo] = React.useState(
    new Date(Date.now() + 3 * 3600_000 + 14 * 86_400_000).toISOString().slice(0, 10),
  );
  const q = useQuery({
    queryKey: ["facility-bookings", from, to],
    queryFn: () => api.get<FacilityBookingRow[]>("/facility/bookings", { from, to }),
  });
  const rows = q.data ?? [];
  const confirmed = rows.filter((r) => r.status === "CONFIRMED" || r.status === "COMPLETED").length;
  const cancelled = rows.filter((r) => r.status === "CANCELLED" || r.status === "NO_SHOW").length;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="border border-line border-t-4 border-t-navy bg-surface p-4 shadow-soft">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              {t("admin.total")}
            </span>
            <CalendarDays className="h-4 w-4 text-navy" aria-hidden />
          </div>
          <p className="mt-2 text-2xl font-bold text-navy">{rows.length}</p>
        </div>
        <div className="border border-line border-t-4 border-t-teal bg-surface p-4 shadow-soft">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              {t("bookings.status.CONFIRMED")}
            </span>
            <CheckCircle2 className="h-4 w-4 text-teal" aria-hidden />
          </div>
          <p className="mt-2 text-2xl font-bold text-navy">{confirmed}</p>
        </div>
        <div className="border border-line border-t-4 border-t-line-strong bg-surface p-4 shadow-soft">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              {t("bookings.status.CANCELLED")}
            </span>
            <Clock className="h-4 w-4 text-ink-muted" aria-hidden />
          </div>
          <p className="mt-2 text-2xl font-bold text-navy">{cancelled}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-4 border border-line bg-surface p-4 shadow-soft">
        <div className="flex flex-wrap gap-3">
          <Field label={t("admin.from")}>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label={t("admin.to")}>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        <p className="flex items-center gap-2 text-xs font-medium text-ink-muted">
          <ShieldCheck className="h-4 w-4 shrink-0 text-teal" aria-hidden />
          <span>{t("admin.nicknameOnly")}</span>
        </p>
      </div>

      <div className="border border-line bg-surface shadow-soft">
        <DataTable
          rows={q.data}
          loading={q.isLoading}
          error={q.isError}
          onRetry={() => void q.refetch()}
          emptyTitle={t("facility.noBookings")}
          columns={[
            {
              key: "when",
              header: t("admin.date"),
              render: (r) => (
                <div>
                  <p className="font-medium text-navy">{formatDate(r.startsAt)}</p>
                  <p className="text-xs text-ink-muted">{formatTime(r.startsAt)}</p>
                </div>
              ),
            },
            {
              key: "pro",
              header: t("admin.professional"),
              render: (r) => <span className="font-medium text-navy">{r.professional}</span>,
            },
            { key: "client", header: t("admin.client"), render: (r) => r.client },
            {
              key: "type",
              header: t("admin.type"),
              render: (r) => (
                <span className="inline-flex items-center gap-1.5 text-sm text-ink">
                  {t(`sessionTypes.${r.sessionType}`)}
                  <span className="text-ink-muted">·</span>
                  <span className="text-ink-muted">{t("common.minutes", { count: r.durationMinutes })}</span>
                </span>
              ),
            },
            {
              key: "status",
              header: t("admin.status"),
              render: (r) => (
                <Badge
                  tone={
                    r.status === "CONFIRMED" ? "success" : r.status === "CANCELLED" ? "danger" : "neutral"
                  }
                >
                  {t(`bookings.status.${r.status}`)}
                </Badge>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}

function StaffList({ f }: { f: FacilityDto }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [identifier, setIdentifier] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState("ALL");
  const [editing, setEditing] = React.useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["facility-me"] });
  const add = useMutation({
    mutationFn: () => api.post("/facility/staff", { identifier }),
    onSuccess: () => {
      setIdentifier("");
      toast({ title: t("common.saved"), tone: "success" });
      refresh();
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  const [removing, setRemoving] = React.useState<{ id: string; name: string } | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/facility/staff/${id}`),
    onSuccess: () => {
      setRemoving(null);
      toast({ title: t("common.saved"), tone: "success" });
      refresh();
    },
  });

  const proTypeLabel = React.useCallback(
    (type: string) =>
      t(`types.${type}`, {
        defaultValue: type
          .toLowerCase()
          .replace(/_/g, " ")
          .replace(/\b\w/g, (c) => c.toUpperCase()),
      }),
    [t],
  );
  const proTypeTone = (type: string): "teal" | "navy" | "success" | "warning" | "neutral" => {
    switch (type) {
      case "PSYCHIATRIST":
        return "navy";
      case "CLINICAL_PSYCHOLOGIST":
        return "teal";
      case "COUNSELOR":
        return "success";
      case "PSYCHIATRIC_NURSE":
        return "warning";
      default:
        return "neutral";
    }
  };

  const staffTypes = React.useMemo(
    () => Array.from(new Set<string>([...PROFESSIONAL_TYPES, ...f.staff.map((p) => p.type)])),
    [f.staff],
  );
  const query = search.trim().toLowerCase();
  const filteredStaff = React.useMemo(
    () =>
      f.staff.filter((p) => {
        if (typeFilter !== "ALL" && p.type !== typeFilter) return false;
        if (!query) return true;
        const name = [p.title, p.fullName].filter(Boolean).join(" ").toLowerCase();
        const typeLabel = proTypeLabel(p.type).toLowerCase();
        const specs = p.specializations.map((s) => s.name.toLowerCase()).join(" ");
        return name.includes(query) || typeLabel.includes(query) || specs.includes(query);
      }),
    [f.staff, typeFilter, query, proTypeLabel],
  );
  const hasFilters = query.length > 0 || typeFilter !== "ALL";

  return (
    <div className="space-y-5">
      <div className="border border-line border-t-4 border-t-teal bg-surface p-5 shadow-soft">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (identifier.trim().length >= 3) add.mutate();
          }}
        >
          <Field label={t("facility.addStaff")} hint={t("facility.addStaffHint")} className="min-w-64 flex-1">
            <Input value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
          </Field>
          <Button type="submit" loading={add.isPending} disabled={identifier.trim().length < 3}>
            <Plus className="h-4 w-4" aria-hidden />
            {t("facility.addStaff")}
          </Button>
        </form>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 border border-line bg-surface p-4 shadow-soft">
        <div className="flex flex-1 flex-wrap items-end gap-3">
          <Field label={t("admin.search")} className="min-w-56 flex-1 sm:max-w-xs">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                aria-hidden
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("home.searchPlaceholderShort")}
                className="pl-9"
              />
            </div>
          </Field>
          <Field label={t("admin.type")} className="w-full sm:w-52">
            <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="ALL">{t("admin.all")}</option>
              {staffTypes.map((tp) => (
                <option key={tp} value={tp}>
                  {proTypeLabel(tp)}
                </option>
              ))}
            </Select>
          </Field>
          {hasFilters && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setSearch("");
                setTypeFilter("ALL");
              }}
            >
              {t("search.clearFilters")}
            </Button>
          )}
        </div>
        <p className="text-xs font-medium text-ink-muted">
          {filteredStaff.length} / {f.staff.length}
        </p>
      </div>

      <div className="border border-line bg-surface shadow-soft">
        <DataTable
          rows={filteredStaff}
          emptyTitle={f.staff.length === 0 ? t("facility.noStaff") : t("admin.emptyList")}
          columns={[
            {
              key: "pro",
              header: t("admin.professional"),
              className: "min-w-48",
              render: (p) => {
                const displayName = [p.title, p.fullName].filter(Boolean).join(" ");
                const initials = p.fullName
                  .split(" ")
                  .slice(0, 2)
                  .map((part) => part[0])
                  .join("")
                  .toUpperCase();
                return (
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal/12 text-xs font-bold text-teal">
                      {initials}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-navy">{displayName}</p>
                      {p.specializations.length > 0 && (
                        <p className="truncate text-xs text-ink-muted">
                          {p.specializations.map((s) => s.name).join(", ")}
                        </p>
                      )}
                    </div>
                  </div>
                );
              },
            },
            {
              key: "type",
              header: t("admin.type"),
              className: "whitespace-nowrap",
              render: (p) => (
                <Badge tone={proTypeTone(p.type)} className="whitespace-nowrap">
                  {proTypeLabel(p.type)}
                </Badge>
              ),
            },
            {
              key: "opd",
              header: t("facility.opd"),
              render: (p) => {
                const opd = f.opd.filter((o) => o.professionalId === p.id);
                if (opd.length === 0) return <span className="text-xs text-ink-muted">—</span>;
                return (
                  <div className="flex flex-wrap gap-1">
                    {opd.map((o, idx) => (
                      <span
                        key={`${o.weekday}-${idx}`}
                        className="inline-flex items-center whitespace-nowrap border border-line bg-page/60 px-2 py-0.5 text-xs text-ink"
                      >
                        <strong className="mr-1 font-semibold text-navy">
                          {weekdayName(o.weekday, i18n.language)}
                        </strong>
                        {o.startTime}–{o.endTime}
                      </span>
                    ))}
                  </div>
                );
              },
            },
            {
              key: "actions",
              header: t("admin.actions"),
              className: "whitespace-nowrap text-right",
              render: (p) => {
                const displayName = [p.title, p.fullName].filter(Boolean).join(" ");
                return (
                  <div className="inline-flex items-center justify-end gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setEditing(p.id)}>
                      <Clock className="h-3.5 w-3.5" aria-hidden />
                      {t("facility.editOpd")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-danger hover:bg-danger/10 hover:text-danger"
                      onClick={() => {
                        remove.reset();
                        setRemoving({ id: p.id, name: displayName });
                      }}
                      aria-label={`${t("facility.remove")} ${p.fullName}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      {t("facility.remove")}
                    </Button>
                  </div>
                );
              },
            },
          ]}
        />
      </div>

      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && !remove.isPending && setRemoving(null)}
        title={t("admin.removeStaffTitle", { name: removing?.name ?? "" })}
        description={t("admin.removeStaffBody")}
        confirmLabel={t("facility.remove")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        tone="danger"
        loading={remove.isPending}
        error={remove.isError ? errMsg(remove.error) : null}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
      {editing && (
        <OpdDialog
          professionalId={editing}
          initial={f.opd.filter((o) => o.professionalId === editing)}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
    </div>
  );
}

function OpdDialog({
  professionalId,
  initial,
  onClose,
  onSaved,
}: {
  professionalId: string;
  initial: OpdHoursDto[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [rows, setRows] = React.useState(
    initial.map(({ weekday, startTime, endTime }) => ({ weekday, startTime, endTime })),
  );
  const save = useMutation({
    mutationFn: () => api.put(`/facility/opd/${professionalId}`, { hours: rows }),
    onSuccess: () => {
      toast({ title: t("common.saved"), tone: "success" });
      onSaved();
      onClose();
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  const set = (i: number, patch: Partial<(typeof rows)[number]>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("facility.editOpd")}
      description={t("facility.opdHint")}
      closeLabel={t("common.close")}
    >
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div
            key={i}
            className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2 border border-line bg-page/40 p-2.5"
          >
            <Field label={t("facility.weekday")}>
              <Select value={r.weekday} onChange={(e) => set(i, { weekday: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <option key={d} value={d}>
                    {weekdayName(d, i18n.language)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("facility.start")}>
              <Input
                type="time"
                value={r.startTime}
                onChange={(e) => set(i, { startTime: e.target.value })}
              />
            </Field>
            <Field label={t("facility.end")}>
              <Input type="time" value={r.endTime} onChange={(e) => set(i, { endTime: e.target.value })} />
            </Field>
            <Button
              variant="ghost"
              onClick={() => setRows(rows.filter((_, j) => j !== i))}
              aria-label={t("facility.remove")}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </Button>
          </div>
        ))}
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setRows([...rows, { weekday: 1, startTime: "08:30", endTime: "12:30" }])}
        >
          <Plus className="h-4 w-4" aria-hidden />
          {t("facility.addHours")}
        </Button>
        <Button
          block
          loading={save.isPending}
          disabled={rows.some((r) => r.startTime >= r.endTime)}
          onClick={() => save.mutate()}
        >
          {t("common.save")}
        </Button>
      </div>
    </Dialog>
  );
}

function FacilityDetails({ f }: { f: FacilityDto }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [address, setAddress] = React.useState(f.address);
  const [phone, setPhone] = React.useState(f.phone);
  const [services, setServices] = React.useState(f.services.join(", "));
  const [hours, setHours] = React.useState(
    Object.entries(f.openingHours ?? {})
      .map(([k, v]) => `${k}: ${v}`)
      .join("\n"),
  );
  const [video, setVideo] = React.useState(f.offersVideoFollowUp);

  const parsedServices = services
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  const parsedHours = hours
    .split("\n")
    .map((l) => l.split(":"))
    .filter((p) => p.length >= 2 && p[0]!.trim())
    .map(([k, ...v]) => [k!.trim().slice(0, 20), v.join(":").trim().slice(0, 60)] as const);

  const save = useMutation({
    mutationFn: () =>
      api.patch("/facility/me", {
        address,
        phone,
        services: parsedServices,
        offersVideoFollowUp: video,
        openingHours: Object.fromEntries(parsedHours),
      }),
    onSuccess: () => {
      toast({ title: t("common.saved"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["facility-me"] });
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1.45fr_1fr]">
      <div className="space-y-4 border border-line border-t-4 border-t-navy bg-surface p-5 shadow-soft sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("facility.address")}>
            <Input value={address} onChange={(e) => setAddress(e.target.value)} />
          </Field>
          <Field label={t("facility.phone")}>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
        </div>

        <Field label={t("facility.servicesComma")}>
          <Input value={services} onChange={(e) => setServices(e.target.value)} />
        </Field>
        {parsedServices.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {parsedServices.map((s, i) => (
              <Badge key={`${s}-${i}`} tone="teal">
                {s}
              </Badge>
            ))}
          </div>
        )}

        <Field label={t("facility.hours")} hint="Mon–Fri: 8:30–17:00">
          <textarea
            className="w-full rounded-control border border-line bg-surface p-3 text-sm text-ink placeholder:text-ink-muted focus:border-teal focus:outline-none"
            rows={4}
            value={hours}
            onChange={(e) => setHours(e.target.value)}
          />
        </Field>

        <div className="border border-line bg-page/50 px-4 py-3">
          <Switch checked={video} onCheckedChange={setVideo} label={t("facility.offersVideo")} />
        </div>

        <div className="flex justify-end border-t border-line pt-4">
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            {t("common.save")}
          </Button>
        </div>
      </div>

      <aside className="space-y-4 border border-line bg-surface p-5 shadow-soft sm:p-6">
        <div className="border-b border-line pb-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal">{f.city}</p>
          <h3 className="mt-1 text-lg font-bold text-navy">{f.name}</h3>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {f.isInternational && (
              <Badge tone="navy" icon={Globe}>
                {t("facility.international")}
              </Badge>
            )}
            {video && (
              <Badge tone="teal" icon={Video}>
                {t("facility.videoFollowUp")}
              </Badge>
            )}
          </div>
        </div>

        <div className="space-y-2.5 text-sm">
          <div className="flex items-start gap-2.5">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-teal" aria-hidden />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                {t("facility.address")}
              </p>
              <p className="text-ink">{address || "—"}</p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <Phone className="mt-0.5 h-4 w-4 shrink-0 text-teal" aria-hidden />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                {t("facility.phone")}
              </p>
              <p className="text-ink">{phone || "—"}</p>
            </div>
          </div>
        </div>

        <div className="border-t border-line pt-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
            {t("facility.services")}
          </p>
          {parsedServices.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {parsedServices.map((s, i) => (
                <span
                  key={`${s}-preview-${i}`}
                  className="border border-line bg-page/60 px-2.5 py-0.5 text-xs font-medium text-ink"
                >
                  {s}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-ink-muted">—</p>
          )}
        </div>

        <div className="border-t border-line pt-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
            {t("facility.hours")}
          </p>
          {parsedHours.length > 0 ? (
            <dl className="divide-y divide-line border border-line bg-page/40 text-xs">
              {parsedHours.map(([day, time], i) => (
                <div key={`${day}-${i}`} className="flex items-center justify-between gap-2 px-3 py-2">
                  <dt className="font-semibold text-navy">{day}</dt>
                  <dd className="text-ink-muted">{time}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-xs text-ink-muted">—</p>
          )}
        </div>
      </aside>
    </div>
  );
}

// ---------------- Platform admin ----------------
interface AdminFacilityRow {
  id: string;
  slug: string;
  name: string;
  city: string;
  address: string;
  phone: string;
  isActive: boolean;
  isInternational: boolean;
  offersVideoFollowUp: boolean;
  staffCount: number;
  admins: string[];
}

export function FacilitiesAdminPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [creating, setCreating] = React.useState(false);
  const [adminFor, setAdminFor] = React.useState<AdminFacilityRow | null>(null);
  const q = useQuery({
    queryKey: ["admin-facilities"],
    queryFn: () => api.get<AdminFacilityRow[]>("/admin/facilities"),
  });
  const toggle = useMutation({
    mutationFn: (r: AdminFacilityRow) => api.patch(`/admin/facilities/${r.id}`, { isActive: !r.isActive }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin-facilities"] }),
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-navy">{t("facility.title")}</h1>
        <Button onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" aria-hidden />
          {t("facility.create")}
        </Button>
      </div>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.isError}
        onRetry={() => void q.refetch()}
        emptyTitle={t("facility.none")}
        columns={[
          {
            key: "name",
            header: t("facility.name"),
            render: (r) => (
              <span className="flex flex-wrap items-center gap-1">
                {r.name}
                {r.isInternational && <Badge tone="navy">{t("facility.international")}</Badge>}
                {r.offersVideoFollowUp && <Badge tone="teal">{t("facility.videoFollowUp")}</Badge>}
              </span>
            ),
          },
          { key: "city", header: t("facility.city"), render: (r) => r.city },
          { key: "staff", header: t("facility.staff"), render: (r) => r.staffCount },
          {
            key: "admins",
            header: t("facility.admins"),
            render: (r) => (r.admins.length ? r.admins.join(", ") : "—"),
          },
          {
            key: "active",
            header: t("facility.active"),
            render: (r) => (
              <Switch
                checked={r.isActive}
                onCheckedChange={() => toggle.mutate(r)}
                aria-label={`${t("facility.active")}: ${r.name}`}
              />
            ),
          },
          {
            key: "actions",
            header: t("admin.actions"),
            render: (r) => (
              <Button size="sm" variant="secondary" onClick={() => setAdminFor(r)}>
                {t("facility.addAdmin")}
              </Button>
            ),
          },
        ]}
      />
      {creating && <CreateFacilityDialog onClose={() => setCreating(false)} />}
      {adminFor && <AddFacilityAdminDialog facility={adminFor} onClose={() => setAdminFor(null)} />}
    </div>
  );
}

function CreateFacilityDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = React.useState({
    name: "",
    slug: "",
    address: "",
    city: "Addis Ababa",
    phone: "",
    services: "",
    isInternational: false,
    offersVideoFollowUp: false,
  });
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  const create = useMutation({
    mutationFn: () =>
      api.post("/admin/facilities", {
        ...form,
        services: form.services
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s.length >= 2),
      }),
    onSuccess: () => {
      toast({ title: t("facility.created"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["admin-facilities"] });
      onClose();
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  const slugify = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("facility.create")}
      closeLabel={t("common.close")}
    >
      <div className="space-y-3">
        <Field label={t("facility.name")}>
          <Input
            value={form.name}
            onChange={(e) => set({ name: e.target.value, slug: form.slug || slugify(e.target.value) })}
          />
        </Field>
        <Field label={t("facility.slug")}>
          <Input value={form.slug} onChange={(e) => set({ slug: slugify(e.target.value) })} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("facility.city")}>
            <Input value={form.city} onChange={(e) => set({ city: e.target.value })} />
          </Field>
          <Field label={t("facility.phone")}>
            <Input value={form.phone} onChange={(e) => set({ phone: e.target.value })} />
          </Field>
        </div>
        <Field label={t("facility.address")}>
          <Input value={form.address} onChange={(e) => set({ address: e.target.value })} />
        </Field>
        <Field label={t("facility.servicesComma")}>
          <Input value={form.services} onChange={(e) => set({ services: e.target.value })} />
        </Field>
        <Checkbox
          checked={form.offersVideoFollowUp}
          onCheckedChange={(v) => set({ offersVideoFollowUp: v === true })}
          label={t("facility.offersVideo")}
        />
        <Checkbox
          checked={form.isInternational}
          onCheckedChange={(v) => set({ isInternational: v === true })}
          label={t("facility.isInternational")}
        />
        <Button
          block
          loading={create.isPending}
          disabled={!form.name || form.slug.length < 3 || !form.address || !form.phone}
          onClick={() => create.mutate()}
        >
          {t("facility.create")}
        </Button>
      </div>
    </Dialog>
  );
}

function AddFacilityAdminDialog({ facility, onClose }: { facility: AdminFacilityRow; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [email, setEmail] = React.useState("");
  const [tempPassword, setTempPassword] = React.useState("");
  const create = useMutation({
    mutationFn: () => api.post(`/admin/facilities/${facility.id}/admins`, { email, tempPassword }),
    onSuccess: () => {
      toast({ title: t("facility.adminCreated"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["admin-facilities"] });
      onClose();
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${t("facility.addAdmin")} · ${facility.name}`}
      closeLabel={t("common.close")}
    >
      <div className="space-y-3">
        <Field label={t("auth.email")}>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </Field>
        <Field label={t("admin.tempPassword")} hint={t("admin.tempPasswordHint")}>
          <Input
            type="text"
            value={tempPassword}
            onChange={(e) => setTempPassword(e.target.value)}
            autoComplete="off"
          />
        </Field>
        <Button
          block
          loading={create.isPending}
          disabled={!email.includes("@") || tempPassword.length < 10}
          onClick={() => create.mutate()}
        >
          {t("facility.addAdmin")}
        </Button>
      </div>
    </Dialog>
  );
}
