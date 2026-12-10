"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

/** Copies text using the clipboard of the window the button lives in (works inside the pop-out window). */
export function CopyButton({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = React.useState(false);
  async function copy(e: React.MouseEvent<HTMLButtonElement>) {
    const win = e.currentTarget.ownerDocument.defaultView ?? window;
    try {
      await win.navigator.clipboard.writeText(text);
    } catch {
      const ta = e.currentTarget.ownerDocument.createElement("textarea");
      ta.value = text;
      e.currentTarget.ownerDocument.body.appendChild(ta);
      ta.select();
      e.currentTarget.ownerDocument.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <button
      type="button"
      onClick={copy}
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-md border border-line bg-surface px-2 text-[11.5px] font-medium text-ink-2 shadow-card transition-colors hover:bg-subtle",
        className,
      )}
    >
      {copied ? <Check className="size-3 text-good" /> : <Copy className="size-3" />}
      {copied ? "Copied" : label}
    </button>
  );
}

function inline(text: string, keyBase: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const k = `${keyBase}-${i++}`;
    if (tok.startsWith("**")) out.push(<strong key={k} className="font-semibold text-ink">{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith("`")) out.push(<code key={k} className="rounded bg-subtle px-1 py-px font-mono text-[12px]">{tok.slice(1, -1)}</code>);
    else out.push(<em key={k}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function tableCells(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
}
const TABLE_DIVIDER = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const isTableStart = (lines: string[], i: number) => lines[i].includes("|") && i + 1 < lines.length && TABLE_DIVIDER.test(lines[i + 1]);

/** Minimal Markdown: headings, paragraphs, lists, tables, block quotes (copyable), code blocks. */
export function Markdown({ text, className }: { text: string; className?: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = line.match(/^(```|~~~+)/)?.[1];
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith(fence)) body.push(lines[i++]);
      i++;
      blocks.push(
        <pre key={key++} className="overflow-x-auto rounded-md bg-subtle p-3 font-mono text-[12px] leading-relaxed">{body.join("\n")}</pre>,
      );
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      blocks.push(<hr key={key++} className="border-line" />);
      i++;
      continue;
    }
    if (isTableStart(lines, i)) {
      const head = tableCells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(tableCells(lines[i++]));
      const k = key++;
      blocks.push(
        <div key={k} className="overflow-x-auto rounded-md border border-line">
          <table className="w-full border-collapse text-[12.5px]">
            <thead className="bg-canvas">
              <tr>
                {head.map((c, j) => (
                  <th key={j} className="border-b border-line px-2.5 py-1.5 text-left font-semibold text-ink">{inline(c, `th${k}-${j}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-b border-line last:border-0">
                  {head.map((_, j) => (
                    <td key={j} className="px-2.5 py-1.5 align-top">{inline(r[j] ?? "", `td${k}-${ri}-${j}`)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) {
      blocks.push(<p key={key++} className="pt-1 text-[13.5px] font-semibold text-ink">{inline(h[2], `h${key}`)}</p>);
      i++;
      continue;
    }
    if (line.startsWith(">")) {
      const body: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) body.push(lines[i++].replace(/^>\s?/, ""));
      const quote = body.join("\n").trim();
      blocks.push(
        <div key={key++} className="rounded-md border border-accent-line bg-accent-soft/50 p-3">
          <p className="whitespace-pre-wrap text-ink">{quote.replace(/\*\*/g, "")}</p>
          <div className="mt-2 flex justify-end">
            <CopyButton text={quote.replace(/\*\*/g, "")} label="Copy message" />
          </div>
        </div>,
      );
      continue;
    }
    if (/^\s*(\d+[.)]|[-*•])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*(\d+[.)]|[-*•])\s+/.test(lines[i])) {
        let item = lines[i++].replace(/^\s*(\d+[.)]|[-*•])\s+/, "");
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*(\d+[.)]|[-*•])\s+/.test(lines[i])) item += " " + lines[i++].trim();
        items.push(item);
      }
      const ListTag = ordered ? "ol" : "ul";
      blocks.push(
        <ListTag key={key++} className={cn("flex flex-col gap-1 pl-5", ordered ? "list-decimal" : "list-disc", "marker:text-faint")}>
          {items.map((it, j) => (
            <li key={j} className="pl-0.5">
              {/^\[[ xX]\]\s/.test(it) ? (
                <>
                  <span className="mr-1 text-faint">{it[1] === " " ? "☐" : "☑"}</span>
                  {inline(it.slice(4), `l${key}-${j}`)}
                </>
              ) : (
                inline(it, `l${key}-${j}`)
              )}
            </li>
          ))}
        </ListTag>,
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(```|~~~|#{1,4}\s|>|\s*(\d+[.)]|[-*•])\s+|\s*-{3,}\s*$)/.test(lines[i]) && !isTableStart(lines, i)) {
      para.push(lines[i++]);
    }
    if (!para.length) para.push(lines[i++]);
    blocks.push(<p key={key++}>{inline(para.join(" "), `p${key}`)}</p>);
  }
  return <div className={cn("flex flex-col gap-2.5 text-[13.5px] leading-relaxed text-ink-2", className)}>{blocks}</div>;
}
