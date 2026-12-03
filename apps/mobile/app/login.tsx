// Login with phone (OTP) or email. New phone users finish a short private sign-up (nickname + consent).
import { ApiError, type AuthResponse } from "@healconnect/shared";
import { router } from "expo-router";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Button, Card, Chip, Input, Screen, Text, Title } from "../src/components/ui";
import { CrisisButton } from "../src/components/CrisisButton";
import { api } from "../src/lib/api";
import { useAuth } from "../src/lib/auth";
import i18n from "../src/lib/i18n";

type Session = AuthResponse & { refreshToken?: string };

export default function LoginScreen() {
  const { t } = useTranslation();
  const { setSession } = useAuth();
  const [mode, setMode] = React.useState<"phone" | "email">("phone");
  const [phone, setPhone] = React.useState("+251");
  const [code, setCode] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [ticket, setTicket] = React.useState<string | null>(null);
  const [nickname, setNickname] = React.useState("");
  const [error, setError] = React.useState<string>();
  const [busy, setBusy] = React.useState(false);

  const finish = async (r: Session) => {
    if (r.user.role !== "CLIENT" && r.user.role !== "PROFESSIONAL") {
      setError(t("mobile.staffUseWeb"));
      return;
    }
    await setSession(r);
    router.replace("/");
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("common.errorTitle"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <View style={{ height: 32 }} />
        <Title>{t("auth.loginTitle")}</Title>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Chip label={t("auth.withPhone")} selected={mode === "phone"} onPress={() => setMode("phone")} />
          <Chip label={t("auth.withEmail")} selected={mode === "email"} onPress={() => setMode("email")} />
        </View>
        <Card>
          {ticket ? (
            <>
              <Input
                label={t("auth.nickname")}
                value={nickname}
                onChangeText={setNickname}
                autoCapitalize="none"
              />
              <Text muted size={14}>
                {t("auth.nicknameHint")}
              </Text>
              <Text size={14}>{t("auth.consentBody")}</Text>
              <Button
                title={t("auth.consentAgree")}
                loading={busy}
                disabled={nickname.trim().length < 2}
                onPress={() =>
                  run(async () =>
                    finish(
                      await api.post<Session>("/auth/otp/complete", {
                        signupTicket: ticket,
                        nickname,
                        consent: true,
                        language: i18n.language,
                      }),
                    ),
                  )
                }
              />
            </>
          ) : mode === "phone" ? (
            <>
              <Input
                label={t("auth.phone")}
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
                autoComplete="tel"
              />
              {sent && (
                <Input
                  label={t("auth.otpLabel")}
                  value={code}
                  onChangeText={setCode}
                  keyboardType="number-pad"
                  maxLength={6}
                  autoComplete="sms-otp"
                  textContentType="oneTimeCode"
                />
              )}
              {!sent ? (
                <Button
                  title={t("auth.sendCode")}
                  loading={busy}
                  disabled={!/^\+[1-9]\d{7,14}$/.test(phone)}
                  onPress={() =>
                    run(async () => void (await api.post("/auth/otp/request", { phone }), setSent(true)))
                  }
                />
              ) : (
                <Button
                  title={t("auth.verify")}
                  loading={busy}
                  disabled={code.length !== 6}
                  onPress={() =>
                    run(async () => {
                      const r = await api.post<Session & { needsProfile?: boolean; signupTicket?: string }>(
                        "/auth/otp/verify",
                        { phone, code },
                      );
                      if (r.needsProfile && r.signupTicket) setTicket(r.signupTicket);
                      else await finish(r);
                    })
                  }
                />
              )}
            </>
          ) : (
            <>
              <Input
                label={t("auth.email")}
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
              />
              <Input
                label={t("auth.password")}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoComplete="password"
              />
              <Button
                title={t("nav.login")}
                loading={busy}
                disabled={!email.includes("@") || password.length < 8}
                onPress={() =>
                  run(async () => finish(await api.post<Session>("/auth/login", { email, password })))
                }
              />
            </>
          )}
          {error ? (
            <Text size={14} style={{ color: "#BE2626" }} accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
        </Card>
      </Screen>
      <CrisisButton />
    </View>
  );
}
