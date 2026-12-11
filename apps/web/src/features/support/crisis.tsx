// Crisis numbers for the crisis dialog and the Support page (SAF-02, SAF-13).
// The built-in numbers show at once, with translated names, even offline or before the server answers.
// The server's list is added when it arrives and kept on the device for the next time.
import { type CrisisLineDto, fmtPhone } from "@healconnect/shared";
import { useQuery } from "@tanstack/react-query";
import { Phone } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";

interface CrisisData {
  lines: CrisisLineDto[];
  callCenter: string | null;
}

const CACHE_KEY = "hc-crisis-lines";
const digits = (p: string) => p.replace(/\D/g, "");

function readCache(lang: string): CrisisData | undefined {
  try {
    const raw = localStorage.getItem(`${CACHE_KEY}-${lang}`);
    return raw ? (JSON.parse(raw) as CrisisData) : undefined;
  } catch {
    return undefined;
  }
}

export function useCrisisLines() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const q = useQuery({
    queryKey: ["crisis-lines", lang],
    queryFn: async () => {
      const d = await api.get<CrisisData>("/crisis-lines");
      try {
        localStorage.setItem(`${CACHE_KEY}-${lang}`, JSON.stringify(d));
      } catch {
        /* storage full or blocked: the built-in numbers still show */
      }
      return d;
    },
    placeholderData: () => readCache(lang),
    staleTime: 60 * 60_000,
    retry: 1,
  });
  const builtIn: CrisisLineDto[] = [
    { id: "police", name: t("crisis.police"), phone: "991", description: null, available: "24/7" },
    { id: "ambulance", name: t("crisis.ambulance"), phone: "907", description: null, available: "24/7" },
  ];
  const callCenter = q.data?.callCenter ?? null;
  // The server's entries replace a built-in one with the same number; the support number is shown once,
  // as "Call support", not again in the list.
  const server = (q.data?.lines ?? []).filter((l) => !callCenter || digits(l.phone) !== digits(callCenter));
  const serverNumbers = new Set(server.map((l) => digits(l.phone)));
  const lines = [...server, ...builtIn.filter((b) => !serverNumbers.has(b.phone))];
  return { lines, callCenter, loading: q.isFetching && !q.data };
}

/** One large row per number (64 px), the whole row calls. */
export function CrisisLineRow({ line, sharp = false }: { line: CrisisLineDto; sharp?: boolean }) {
  const { t } = useTranslation();
  return (
    <a
      href={`tel:${digits(line.phone) || line.phone}`}
      aria-label={t("crisis.callNamed", { name: line.name, phone: fmtPhone(line.phone) })}
      className={`flex min-h-[64px] items-center justify-between gap-3 border border-line bg-surface px-4 py-3 transition-colors hover:border-teal ${
        sharp ? "rounded-none" : "rounded-card"
      }`}
    >
      <span className="min-w-0">
        <span className="block font-semibold text-navy">{line.name}</span>
        {line.description && <span className="block text-sm text-ink-muted">{line.description}</span>}
        {line.available === "24/7" && !line.description && (
          <span className="block text-sm text-ink-muted">{t("crisis.available247")}</span>
        )}
      </span>
      <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-danger px-4 py-2 font-semibold text-on-danger">
        <Phone className="h-4 w-4" aria-hidden />
        {fmtPhone(line.phone)}
      </span>
    </a>
  );
}
