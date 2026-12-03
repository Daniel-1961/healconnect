import { resources } from "@healconnect/shared/i18n";
import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: "en",
    supportedLngs: ["en", "am", "om"],
    interpolation: { escapeValue: false },
    detection: { order: ["localStorage", "navigator"], caches: ["localStorage"], lookupLocalStorage: "hc.lang" },
  });

// Keep <html lang> in sync so Ethiopic font and screen readers use the right language.
const applyLang = (lng: string) => {
  document.documentElement.lang = lng;
};
applyLang(i18n.language);
i18n.on("languageChanged", applyLang);

export const hasChosenLanguage = () => {
  try {
    return localStorage.getItem("hc.lang") !== null && localStorage.getItem("hc.langChosen") === "1";
  } catch {
    return true;
  }
};
export const markLanguageChosen = () => {
  try {
    localStorage.setItem("hc.langChosen", "1");
  } catch {
    /* storage unavailable */
  }
};

export default i18n;
