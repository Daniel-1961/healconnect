import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Button, Screen, Title } from "../src/components/ui";
import { LANGS, setLanguage } from "../src/lib/i18n";

export default function LanguageScreen() {
  const { t } = useTranslation();
  return (
    <Screen>
      <View style={{ height: 48 }} />
      <Title>{t("mobile.chooseLanguage")}</Title>
      {LANGS.map((l) => (
        <Button
          key={l.code}
          title={l.label}
          variant="secondary"
          onPress={async () => {
            await setLanguage(l.code);
            router.replace("/");
          }}
        />
      ))}
    </Screen>
  );
}
