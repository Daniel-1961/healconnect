// Partner facilities (FR-23, Prompt 18).
// FacilityPortalPage: for facility admins (own facility: details, staff list, OPD hours, bookings).
// FacilitiesAdminPage: for platform admins (create, edit, activate, add facility admins).
import { formatDate, formatTime, type FacilityDto, type OpdHoursDto } from "@healconnect/shared";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  Select,
  Spinner,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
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
  const q = useQuery({ queryKey: ["facility-me"], queryFn: () => api.get<FacilityDto>("/facility/me") });
  if (q.isLoading) return <Spinner label={t("common.loading")} className="py-24" />;
  if (!q.data) return <LoadError headingLevel={1} onRetry={q.refetch} />;
  const f = q.data;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-navy">{f.name}</h1>
        <p className="text-ink-muted">
          {f.address}, {f.city}
        </p>
      </div>
      <Tabs defaultValue="bookings">
        <TabsList>
          <TabsTrigger value="bookings">{t("facility.bookings")}</TabsTrigger>
          <TabsTrigger value="staff">{t("facility.staffList")}</TabsTrigger>
          <TabsTrigger value="details">{t("facility.details")}</TabsTrigger>
        </TabsList>
        <TabsContent value="bookings">
          <FacilityBookings />
        </TabsContent>
        <TabsContent value="staff">
          <StaffList f={f} />
        </TabsContent>
        <TabsContent value="details">
          <FacilityDetails f={f} />
        </TabsContent>
      </Tabs>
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
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Field label={t("admin.from")}>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label={t("admin.to")}>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      <p className="text-sm text-ink-muted">{t("admin.nicknameOnly")}</p>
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
            render: (r) => `${formatDate(r.startsAt)} ${formatTime(r.startsAt)}`,
          },
          { key: "pro", header: t("admin.professional"), render: (r) => r.professional },
          { key: "client", header: t("admin.client"), render: (r) => r.client },
          {
            key: "type",
            header: t("admin.type"),
            render: (r) =>
              `${t(`sessionTypes.${r.sessionType}`)} · ${t("common.minutes", { count: r.durationMinutes })}`,
          },
          {
            key: "status",
            header: t("admin.status"),
            render: (r) => (
              <Badge
                tone={r.status === "CONFIRMED" ? "success" : r.status === "CANCELLED" ? "danger" : "neutral"}
              >
                {t(`bookings.status.${r.status}`)}
              </Badge>
            ),
          },
        ]}
      />
    </div>
  );
}

function StaffList({ f }: { f: FacilityDto }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [identifier, setIdentifier] = React.useState("");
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
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <form
          className="flex flex-wrap items-end gap-2"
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
      </Card>
      <ul className="space-y-2">
        {f.staff.map((p) => {
          const opd = f.opd.filter((o) => o.professionalId === p.id);
          return (
            <li key={p.id}>
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-medium text-navy">{[p.title, p.fullName].filter(Boolean).join(" ")}</p>
                  <p className="text-sm text-ink-muted">{t(`types.${p.type}`)}</p>
                  <p className="text-sm text-ink-muted">
                    {t("facility.opd")}:{" "}
                    {opd.length
                      ? opd
                          .map((o) => `${weekdayName(o.weekday, i18n.language)} ${o.startTime}–${o.endTime}`)
                          .join(", ")
                      : "—"}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setEditing(p.id)}>
                    {t("facility.editOpd")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      remove.reset();
                      setRemoving({ id: p.id, name: [p.title, p.fullName].filter(Boolean).join(" ") });
                    }}
                    aria-label={`${t("facility.remove")} ${p.fullName}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                    {t("facility.remove")}
                  </Button>
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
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
          <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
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
  const save = useMutation({
    mutationFn: () =>
      api.patch("/facility/me", {
        address,
        phone,
        services: services
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s.length >= 2),
        offersVideoFollowUp: video,
        openingHours: Object.fromEntries(
          hours
            .split("\n")
            .map((l) => l.split(":"))
            .filter((p) => p.length >= 2 && p[0]!.trim())
            .map(([k, ...v]) => [k!.trim().slice(0, 20), v.join(":").trim().slice(0, 60)]),
        ),
      }),
    onSuccess: () => {
      toast({ title: t("common.saved"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["facility-me"] });
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  return (
    <Card className="max-w-xl space-y-3 p-4">
      <Field label={t("facility.address")}>
        <Input value={address} onChange={(e) => setAddress(e.target.value)} />
      </Field>
      <Field label={t("facility.phone")}>
        <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
      </Field>
      <Field label={t("facility.servicesComma")}>
        <Input value={services} onChange={(e) => setServices(e.target.value)} />
      </Field>
      <Field label={t("facility.hours")} hint="Mon–Fri: 8:30–17:00">
        <textarea
          className="w-full rounded-lg border border-line bg-surface p-3"
          rows={4}
          value={hours}
          onChange={(e) => setHours(e.target.value)}
        />
      </Field>
      <Switch checked={video} onCheckedChange={setVideo} label={t("facility.offersVideo")} />
      <Button loading={save.isPending} onClick={() => save.mutate()}>
        {t("common.save")}
      </Button>
    </Card>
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
