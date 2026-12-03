// Call center console placeholder; completed in Prompt 14.
import { useTranslation } from "react-i18next";

export default function SupportPage() {
  const { t } = useTranslation();
  return <h1 className="text-2xl font-bold text-navy">{t("admin.callCenter")}</h1>;
}
