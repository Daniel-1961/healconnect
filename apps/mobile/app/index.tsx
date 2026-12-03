// Start: language first (FR-17), then login, then the client or professional screens.
import { Redirect } from "expo-router";
import * as React from "react";
import { Loading } from "../src/components/ui";
import { useAuth } from "../src/lib/auth";
import { loadSavedLanguage } from "../src/lib/i18n";

export default function Index() {
  const { user, ready } = useAuth();
  const [lang, setLang] = React.useState<boolean | null>(null);
  React.useEffect(() => void loadSavedLanguage().then(setLang), []);
  if (!ready || lang === null) return <Loading label="Loading" />;
  if (!lang) return <Redirect href="/language" />;
  if (!user) return <Redirect href="/login" />;
  return <Redirect href={user.role === "PROFESSIONAL" ? "/(pro)" : "/(client)"} />;
}
