// FR-25, SAF-02: calm dialog with emergency numbers, a clear "not an emergency service" note, and support.
// Numbers show at once (built-in ones, then the server's), never a loading state and never a login wall.
import { Alert, Button, Dialog } from "@healconnect/ui";
import { Info, MessageCircle, Phone, Wind } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { CrisisLineRow, useCrisisLines } from "../features/support/crisis";

export function CrisisDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const { lines, callCenter } = useCrisisLines();

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("crisis.title")}
      description={t("crisis.body")}
      closeLabel={t("common.close")}
      tone="calm"
    >
      <ul className="space-y-2">
        {lines.map((l) => (
          <li key={l.id}>
            <CrisisLineRow line={l} />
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
        <Button asChild variant="secondary" size="lg" className={callCenter ? undefined : "sm:col-span-2"}>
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
