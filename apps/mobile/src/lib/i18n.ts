// Same translations as the web (packages/shared). The chosen language is kept on the device.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { resources } from "@healconnect/shared/i18n";
import { getLocales } from "expo-localization";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";

export const LANG_KEY = "hc.lang";
export type Lang = "en" | "am" | "om";
export const LANGS: { code: Lang; label: string }[] = [
  { code: "am", label: "አማርኛ" },
  { code: "om", label: "Afaan Oromoo" },
  { code: "en", label: "English" },
];

const device = getLocales()[0]?.languageCode ?? "en";
void i18n.use(initReactI18next).init({
  resources,
  lng: ["am", "om"].includes(device) ? device : "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

export async function loadSavedLanguage(): Promise<boolean> {
  const saved = await AsyncStorage.getItem(LANG_KEY);
  if (saved) await i18n.changeLanguage(saved);
  return !!saved;
}

export async function setLanguage(lang: Lang) {
  await AsyncStorage.setItem(LANG_KEY, lang);
  await i18n.changeLanguage(lang);
}

export default i18n;
