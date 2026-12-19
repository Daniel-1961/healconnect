// FR-24: rate a completed session. 1-5 stars, optional text and tags, anonymous by default.
import { REVIEW_TAGS } from "@healconnect/shared";
import { Alert, Button, Dialog, Field, FilterChips, Rating, Switch, Textarea } from "@healconnect/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";

export function ReviewDialog({
  sessionId,
  organizationName,
  onClose,
}: {
  sessionId: string;
  /** Organization sessions are rated for the organization (stage O6) */
  organizationName?: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [rating, setRating] = React.useState(0);
  const [text, setText] = React.useState("");
  const [tags, setTags] = React.useState<string[]>([]);
  const [anon, setAnon] = React.useState(true);
  const qc = useQueryClient();
  const send = useMutation({
    mutationFn: () =>
      api.post("/reviews", { sessionId, rating, text: text || undefined, tags, isAnonymous: anon }),
    // The bookings list hides "Rate your session" once a review exists (WEB-11)
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["bookings"] }),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={organizationName ? t("review.orgTitle", { name: organizationName }) : t("review.title")}
      closeLabel={t("common.close")}
    >
      {send.isSuccess ? (
        <>
          <Alert tone="success">{t("review.thanks")}</Alert>
          <Button block className="mt-4" onClick={onClose}>
            {t("common.done")}
          </Button>
        </>
      ) : (
        <div className="space-y-4">
          {send.isError && <Alert tone="danger">{apiErrorMessage(t, send.error)}</Alert>}
          <fieldset>
            <legend className="hc-label">{t("review.rating")}</legend>
            <Rating
              value={rating}
              onChange={setRating}
              label={t("review.rating")}
              starLabel={(n) => t("review.star", { count: n })}
            />
          </fieldset>
          <fieldset>
            <legend className="hc-label mb-2">{t("review.tags")}</legend>
            <FilterChips
              label={t("review.tags")}
              selected={tags}
              onToggle={(v) => setTags((x) => (x.includes(v) ? x.filter((y) => y !== v) : [...x, v]))}
              options={REVIEW_TAGS.map((v) => ({ value: v, label: t(`review.tagNames.${v}`) }))}
            />
          </fieldset>
          <Field label={t("review.text")}>
            <Textarea rows={3} maxLength={600} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <Switch checked={anon} onCheckedChange={setAnon} label={t("review.anonymous")} />
          <Button
            block
            size="lg"
            disabled={rating === 0}
            loading={send.isPending}
            onClick={() => send.mutate()}
          >
            {t("review.submit")}
          </Button>
        </div>
      )}
    </Dialog>
  );
}
