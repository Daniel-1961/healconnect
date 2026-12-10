// Professional tools during a session: private notes, documents the client shared (FR-19), prescription (FR-20).
// The same tools are on the booking page (/pro/bookings/:id), before and after the session (PRO-02).
import { Drawer, Tabs, TabsContent, TabsList, TabsTrigger } from "@healconnect/ui";
import { useTranslation } from "react-i18next";
import { ClientDocs, NotesEditor, PrescriptionTool } from "./SessionTools";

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
      title={t("session.toolsTitle")}
      closeLabel={t("common.close")}
      side="right"
    >
      <Tabs defaultValue="notes">
        <TabsList className="w-full flex-wrap">
          <TabsTrigger value="notes">{t("session.notes")}</TabsTrigger>
          <TabsTrigger value="docs">{t("session.clientDocs")}</TabsTrigger>
          {canPrescribe && <TabsTrigger value="rx">{t("docs.prescriptions")}</TabsTrigger>}
        </TabsList>
        <TabsContent value="notes">{open && <NotesEditor sessionId={sessionId} />}</TabsContent>
        <TabsContent value="docs">{clientId && <ClientDocs clientId={clientId} />}</TabsContent>
        {canPrescribe && (
          <TabsContent value="rx">
            {/* The drawer is open during the session, so it has started; the server checks again */}
            <PrescriptionTool sessionId={sessionId} started />
          </TabsContent>
        )}
      </Tabs>
    </Drawer>
  );
}
