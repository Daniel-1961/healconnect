import * as React from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { useLock } from "../lib/lock";
import { colors, spacing } from "../theme";
import { Button, Input, Text, Title } from "./ui";

export function LockScreen() {
  const { t } = useTranslation();
  const { unlockWithPin, unlockWithBiometrics, biometrics, canUseBiometrics } = useLock();
  const [pin, setPin] = React.useState("");
  const [error, setError] = React.useState<string>();
  React.useEffect(() => {
    if (biometrics && canUseBiometrics) void unlockWithBiometrics();
  }, [biometrics, canUseBiometrics, unlockWithBiometrics]);
  const submit = async () => {
    const r = await unlockWithPin(pin);
    setPin("");
    if (!r.ok)
      setError(
        r.waitMs > 0
          ? t("mobile.waitSeconds", { seconds: Math.ceil(r.waitMs / 1000) })
          : t("mobile.wrongPin"),
      );
  };
  // Covers everything so nothing private shows behind it
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: colors.page, padding: spacing.lg, justifyContent: "center", gap: spacing.md },
      ]}
      accessibilityViewIsModal
    >
      <Title>{t("mobile.unlockTitle")}</Title>
      <Input
        label={t("mobile.unlockTitle")}
        value={pin}
        onChangeText={setPin}
        keyboardType="number-pad"
        secureTextEntry
        maxLength={6}
        autoFocus
        onSubmitEditing={() => void submit()}
      />
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
      <Button title={t("mobile.unlock")} disabled={pin.length < 4} onPress={() => void submit()} />
      {biometrics && canUseBiometrics && (
        <Button
          title={t("mobile.useBiometrics")}
          variant="secondary"
          onPress={() => void unlockWithBiometrics()}
        />
      )}
    </View>
  );
}
