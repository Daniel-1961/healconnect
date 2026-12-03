// Account settings shared by clients and professionals: language, app lock (PIN/biometrics), discreet app, log out.
import { router } from "expo-router";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Switch, View } from "react-native";
import { useAuth } from "../lib/auth";
import { LANGS, setLanguage } from "../lib/i18n";
import { isAcceptablePin } from "../lib/lock-logic";
import { useLock } from "../lib/lock";
import { colors } from "../theme";
import { Button, Card, Chip, Input, Screen, Text, Title } from "./ui";

export function AccountScreen() {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const lock = useLock();
  const [pin, setPin] = React.useState("");
  const [pin2, setPin2] = React.useState("");
  const [editing, setEditing] = React.useState(false);
  const [msg, setMsg] = React.useState<string>();
  const savePin = async () => {
    if (!isAcceptablePin(pin)) return setMsg(t("mobile.pinWeak"));
    if (pin !== pin2) return setMsg(t("mobile.pinMismatch"));
    await lock.setPin(pin);
    setPin("");
    setPin2("");
    setEditing(false);
    setMsg(t("mobile.pinSaved"));
  };
  return (
    <Screen>
      <Title>{t("account.title")}</Title>
      <Card>
        <Text weight="semibold">
          {user?.client?.nickname ?? user?.professional?.fullName ?? user?.email ?? user?.phone}
        </Text>
      </Card>
      <Card>
        <Text weight="semibold">{t("nav.language")}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {LANGS.map((l) => (
            <Chip
              key={l.code}
              label={l.label}
              selected={i18n.language === l.code}
              onPress={() => void setLanguage(l.code)}
            />
          ))}
        </View>
      </Card>
      <Card>
        <Text weight="semibold">{t("mobile.lockTitle")}</Text>
        <Text muted size={14}>
          {t("mobile.lockHint")}
        </Text>
        {editing || !lock.enabled ? (
          editing ? (
            <>
              <Input
                label={t("mobile.newPin")}
                value={pin}
                onChangeText={setPin}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={6}
              />
              <Input
                label={t("mobile.confirmPin")}
                value={pin2}
                onChangeText={setPin2}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={6}
              />
              <Button title={t("common.save")} disabled={pin.length < 4} onPress={() => void savePin()} />
            </>
          ) : (
            <Button title={t("mobile.setPin")} onPress={() => setEditing(true)} />
          )
        ) : (
          <>
            {lock.canUseBiometrics && (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  minHeight: 44,
                }}
              >
                <Text style={{ flex: 1 }}>{t("mobile.useBiometrics")}</Text>
                <Switch
                  value={lock.biometrics}
                  onValueChange={(v) => void lock.setBiometrics(v)}
                  trackColor={{ true: colors.teal }}
                  accessibilityLabel={t("mobile.useBiometrics")}
                />
              </View>
            )}
            <Button title={t("mobile.changePin")} variant="secondary" onPress={() => setEditing(true)} />
            <Button title={t("mobile.removePin")} variant="ghost" onPress={() => void lock.removePin()} />
          </>
        )}
        {msg ? <Text size={14}>{msg}</Text> : null}
      </Card>
      <Card>
        <Text weight="semibold">{t("mobile.discreetTitle")}</Text>
        <Text muted size={14}>
          {t("mobile.discreetHint")}
        </Text>
      </Card>
      <Button
        title={t("common.signOut")}
        variant="secondary"
        onPress={async () => {
          await logout();
          router.replace("/login");
        }}
      />
    </Screen>
  );
}
