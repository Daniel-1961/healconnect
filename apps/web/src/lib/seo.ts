import * as React from "react";

/** Sets the page title and description (SEO, Prompt 5). Lightweight: no extra library. */
export function useSeo(title: string, description?: string) {
  React.useEffect(() => {
    const prev = document.title;
    document.title = title ? `${title} · HealConnect` : "HealConnect";
    let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const prevDesc = meta?.content;
    if (description) {
      if (!meta) {
        meta = document.createElement("meta");
        meta.name = "description";
        document.head.appendChild(meta);
      }
      meta.content = description.slice(0, 160);
    }
    return () => {
      document.title = prev;
      if (meta && prevDesc !== undefined) meta.content = prevDesc;
    };
  }, [title, description]);
}
