// Tiny, safe markdown renderer for self-help articles (FR-27).
// Supports headings (##, ###), paragraphs, bullet and numbered lists, **bold**, *italic* and [links](https://...).
// It builds React elements only: no raw HTML is ever inserted, so content cannot inject scripts.
import * as React from "react";

function inline(text: string, key: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[2]) out.push(<strong key={k}>{m[2]}</strong>);
    else if (m[3]) out.push(<em key={k}>{m[3]}</em>);
    else if (m[4] && m[5]) {
      const external = m[5].startsWith("http");
      out.push(
        <a
          key={k}
          href={m[5]}
          className="text-teal underline underline-offset-2"
          {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        >
          {m[4]}
        </a>,
      );
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ source }: { source: string }) {
  const blocks = source.replace(/\r\n/g, "\n").split(/\n{2,}/);
  return (
    <div className="space-y-4 text-lg leading-relaxed text-ink">
      {blocks.map((block, bi) => {
        const lines = block.split("\n").filter((l) => l.trim());
        if (lines.length === 0) return null;
        const k = `b${bi}`;
        if (/^###\s/.test(lines[0]!))
          return (
            <h3 key={k} className="pt-2 text-xl font-semibold text-navy">
              {inline(lines[0]!.replace(/^###\s/, ""), k)}
            </h3>
          );
        if (/^##?\s/.test(lines[0]!))
          return (
            <h2 key={k} className="pt-2 text-2xl font-semibold text-navy">
              {inline(lines[0]!.replace(/^##?\s/, ""), k)}
            </h2>
          );
        if (lines.every((l) => /^\s*[-*]\s/.test(l)))
          return (
            <ul key={k} className="list-disc space-y-1 ps-6">
              {lines.map((l, li) => (
                <li key={li}>{inline(l.replace(/^\s*[-*]\s/, ""), `${k}-${li}`)}</li>
              ))}
            </ul>
          );
        if (lines.every((l) => /^\s*\d+[.)]\s/.test(l)))
          return (
            <ol key={k} className="list-decimal space-y-1 ps-6">
              {lines.map((l, li) => (
                <li key={li}>{inline(l.replace(/^\s*\d+[.)]\s/, ""), `${k}-${li}`)}</li>
              ))}
            </ol>
          );
        return <p key={k}>{inline(lines.join(" "), k)}</p>;
      })}
    </div>
  );
}
