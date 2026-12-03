import { Button, EmptyState } from "@healconnect/ui";
import { Compass } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <div className="hc-container py-16">
      <EmptyState
        icon={Compass}
        title={t("common.notFound")}
        action={
          <Button asChild>
            <Link to="/">{t("common.goHome")}</Link>
          </Button>
        }
      />
    </div>
  );
}
