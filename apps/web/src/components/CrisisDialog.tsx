// FR-25: calm dialog with emergency numbers, a clear "not an emergency service" note, and a call-support button.
import type { CrisisLineDto } from "@healconnect/shared";
import { Alert, Button, Dialog, Skeleton } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import { Info, MessageCircle, Phone, Wind } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api } from "../lib/api";

// Shown if the network fails: the crisis dialog must always show numbers, even offline.
const OFFLINE_FALLBACK: CrisisLineDto[] = [
  { id: "police", name: "Police", phone: "991", description: null, available: "24/7" },
  { id: "ambulance", name: "Ambulance (Red Cross)", phone: "907", description: null, available: "24/7" },
];

export function CrisisDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["crisis-lines"],
    queryFn: () => api.get<{ lines: CrisisLineDto[]; callCenter: string }>("/crisis-lines"),
    enabled: open,
    staleTime: 60 * 60_000,
  });
  const lines = data?.lines ?? (isError ? OFFLINE_FALLBACK : []);
  const callCenter = data?.callCenter;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("crisis.title")} description={t("crisis.body")} closeLabel={t("common.close")} tone="calm">
      <ul className="space-y-2">
        {isLoading &&
          [0, 1, 2].map((i) => (
            <li key={i}>
              <Skeleton className="h-16 w-full" />
            </li>
          ))}
        {lines.map((l) => (
          <li key={l.id}>
            <a
              href={`tel:${l.phone}`}
              className="flex min-h-[64px] items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3 hover:border-teal"
            >
              <span>
                <span className="block font-semibold text-navy">{l.name}</span>
                {l.description && <span className="block text-sm text-ink-muted">{l.description}</span>}
              </span>
              <span className="inline-flex shrink-0 items-center gap-2 rounded-full bg-danger px-4 py-2 font-semibold text-white">
                <Phone className="h-4 w-4" aria-hidden />
                {l.phone}
              </span>
            </a>
          </li>
        ))}
      </ul>

      <Alert tone="info" icon={Info} className="mt-4">
        {t("crisis.notEmergency")}
      </Alert>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {callCenter && (
          <Button asChild size="lg">
            <a href={`tel:${callCenter}`}>
              <Phone className="h-5 w-5" aria-hidden />
              {t("crisis.callSupport")}
            </a>
          </Button>
        )}
        <Button asChild variant="secondary" size="lg">
          <Link to="/support" onClick={() => onOpenChange(false)}>
            <MessageCircle className="h-5 w-5" aria-hidden />
            {t("crisis.chatSupport")}
          </Link>
        </Button>
      </div>
      <Button asChild variant="ghost" block className="mt-2">
        <Link to="/self-help/breathing" onClick={() => onOpenChange(false)}>
          <Wind className="h-5 w-5" aria-hidden />
          {t("crisis.breathing")}
        </Link>
      </Button>
    </Dialog>
  );
}
