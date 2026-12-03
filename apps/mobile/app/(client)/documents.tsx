// My documents (FR-19): upload a PDF or photo, choose who sees it, open prescriptions (signed links, 5 minutes).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import * as WebBrowser from "expo-web-browser";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Button, Card, Chip, Empty, Loading, Screen, Text, Title } from "../../src/components/ui";
import { api } from "../../src/lib/api";

interface Doc {
  id: string;
  kind: string;
  fileName: string;
  sharedWith: { id: string; name: string }[];
}
interface Rx {
  id: string;
  verificationCode: string;
  status: string;
  issuedAt: string;
  doctorName: string;
}

export default function DocumentsScreen() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["documents"],
    queryFn: () => api.get<{ documents: Doc[]; professionals: { id: string; name: string }[] }>("/documents"),
  });
  const rx = useQuery({ queryKey: ["my-rx"], queryFn: () => api.get<Rx[]>("/prescriptions") });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["documents"] });
  const upload = useMutation({
    mutationFn: async () => {
      const pick = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "image/jpeg", "image/png"],
        copyToCacheDirectory: true,
      });
      const file = pick.canceled ? null : pick.assets[0];
      if (!file) return;
      if ((file.size ?? 0) > 10 * 1024 * 1024) throw new Error(t("pro.fileHint"));
      const form = new FormData();
      form.append("kind", "OTHER");
      // React Native FormData file part
      form.append("file", {
        uri: file.uri,
        name: file.name,
        type: file.mimeType ?? "application/octet-stream",
      } as unknown as Blob);
      await api.upload("/documents", form);
    },
    onSuccess: refresh,
  });
  const share = useMutation({
    mutationFn: ({ doc, pro, on }: { doc: string; pro: string; on: boolean }) =>
      on ? api.put(`/documents/${doc}/share/${pro}`) : api.delete(`/documents/${doc}/share/${pro}`),
    onSuccess: refresh,
  });
  const openSigned = async (path: string) => {
    const { url } = await api.get<{ url: string }>(path);
    await WebBrowser.openBrowserAsync(url);
  };
  return (
    <Screen>
      <Title>{t("docs.title")}</Title>
      <Button title={t("docs.upload")} loading={upload.isPending} onPress={() => upload.mutate()} />
      <Text muted size={14}>
        {t("pro.fileHint")}
      </Text>
      {q.isLoading ? (
        <Loading label={t("common.loading")} />
      ) : !q.data?.documents.length ? (
        <Empty title={t("docs.empty")} />
      ) : (
        q.data.documents.map((d) => (
          <Card key={d.id}>
            <Text weight="semibold">{d.fileName}</Text>
            <Button
              title={t("docs.view")}
              variant="secondary"
              onPress={() => void openSigned(`/documents/${d.id}/url`)}
            />
            <Text size={14} muted>
              {t("docs.shareWith")}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {q.data.professionals.map((p) => {
                const on = d.sharedWith.some((s) => s.id === p.id);
                return (
                  <Chip
                    key={p.id}
                    label={p.name}
                    selected={on}
                    onPress={() => share.mutate({ doc: d.id, pro: p.id, on: !on })}
                  />
                );
              })}
            </View>
          </Card>
        ))
      )}
      <Title>{t("docs.prescriptions")}</Title>
      {!rx.data?.length ? (
        <Empty title={t("docs.noPrescriptions")} />
      ) : (
        rx.data.map((r) => (
          <Card key={r.id}>
            <Text weight="semibold">{r.doctorName}</Text>
            <Text muted size={14}>
              {new Date(r.issuedAt).toLocaleDateString()} ·{" "}
              {r.status === "CANCELLED" ? t("docs.cancelledRx") : r.verificationCode}
            </Text>
            {r.status !== "CANCELLED" && (
              <Button
                title={t("docs.download")}
                variant="secondary"
                onPress={() => void openSigned(`/prescriptions/${r.id}/pdf`)}
              />
            )}
          </Card>
        ))
      )}
    </Screen>
  );
}
