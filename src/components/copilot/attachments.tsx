"use client";

import { useCallback, useRef, useState } from "react";
import { Download, FileText, Loader2, Sparkles, X } from "lucide-react";
import { Alert, Button, Dialog } from "@/components/ui";
import { cn, readApiError } from "@/lib/utils";
import { CopyButton, Markdown } from "./markdown";

export const ATTACH_ACCEPT = ".pdf,.docx,.txt,.md,.csv,.json,.vtt,.srt";

export interface UiAttachment {
  id: string;
  filename: string;
  char_count?: number;
  truncated?: boolean;
  uploading?: boolean;
}

/** Files attached to the current conversation; the AI reads their full text for the rest of the session. */
export function useAttachments(ensureSession: () => Promise<string>) {
  const [files, setFiles] = useState<UiAttachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const upload = useCallback(
    async (file: File) => {
      setError(null);
      const gen = generation.current;
      const tempId = `tmp-${Date.now()}-${Math.random()}`;
      setFiles((f) => [...f, { id: tempId, filename: file.name, uploading: true }]);
      try {
        const sessionId = await ensureSession();
        const form = new FormData();
        form.set("sessionId", sessionId);
        form.set("file", file);
        const res = await fetch("/api/copilot/attachments", { method: "POST", body: form });
        if (!res.ok) throw new Error(await readApiError(res));
        const { attachment } = (await res.json()) as { attachment: UiAttachment };
        if (gen !== generation.current) return;
        setFiles((f) => f.map((x) => (x.id === tempId ? attachment : x)));
      } catch (err) {
        if (gen !== generation.current) return;
        setFiles((f) => f.filter((x) => x.id !== tempId));
        setError(err instanceof Error ? err.message : "Could not attach the file.");
      }
    },
    [ensureSession],
  );

  const remove = useCallback(async (id: string) => {
    setFiles((f) => f.filter((x) => x.id !== id));
    if (!id.startsWith("tmp-")) await fetch(`/api/copilot/attachments/${id}`, { method: "DELETE" }).catch(() => {});
  }, []);

  const reset = useCallback(() => {
    generation.current++;
    setFiles([]);
    setError(null);
  }, []);

  return { files, error, upload, remove, reset, clearError: () => setError(null), uploading: files.some((f) => f.uploading) };
}

export type AttachmentsState = ReturnType<typeof useAttachments>;

export function AttachmentChips({ state }: { state: AttachmentsState }) {
  if (!state.files.length && !state.error) return null;
  return (
    <div className="flex flex-wrap gap-1.5 px-2.5 pt-2.5">
      {state.files.map((f) => (
        <span
          key={f.id}
          className={cn(
            "inline-flex max-w-full items-center gap-1 rounded-md border border-line bg-canvas py-0.5 pl-1.5 pr-0.5 text-[11.5px] text-ink-2",
            f.uploading && "opacity-70",
          )}
          title={f.truncated ? "Very long file: the AI reads the first part only" : f.filename}
        >
          {f.uploading ? <Loader2 className="size-3 shrink-0 animate-spin" /> : <FileText className="size-3 shrink-0 text-accent" />}
          <span className="truncate">{f.filename}</span>
          {f.truncated ? <span className="text-warn">· partial</span> : null}
          <button
            type="button"
            onClick={() => void state.remove(f.id)}
            className="flex size-5 shrink-0 items-center justify-center rounded text-faint hover:bg-hover hover:text-ink"
            aria-label={`Remove ${f.filename}`}
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      {state.error ? (
        <button type="button" onClick={state.clearError} className="w-full text-left text-[11.5px] text-bad">
          {state.error}
        </button>
      ) : null}
    </div>
  );
}

/** "Generate context": a Markdown document of the conversation, files and screen memory to copy or download. */
export function GenerateContextButton({
  getSessionId,
  disabled,
  title,
  size = "sm",
}: {
  getSessionId: () => string | null;
  disabled?: boolean;
  title: string;
  size?: "sm" | "md";
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [markdown, setMarkdown] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function generate() {
    setOpen(true);
    setError(null);
    setMarkdown("");
    const id = getSessionId();
    if (!id) {
      setError("Nothing to summarise yet. Chat or attach a file first.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`/api/copilot/sessions/${id}/context`, { method: "POST" });
      if (!res.ok) throw new Error(await readApiError(res));
      setMarkdown(((await res.json()) as { markdown: string }).markdown);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate the context.");
    } finally {
      setLoading(false);
    }
  }

  function download() {
    const stamp0 = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    const native = (window as unknown as { CopilotAndroid?: { shareText(f: string, t: string): void } }).CopilotAndroid;
    if (native) {
      // Android app: WebView cannot save blob downloads, so open the share sheet (WhatsApp, Drive, Files…).
      native.shareText(`${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-context-${stamp0}.md`, markdown);
      return;
    }
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-context-${stamp}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <>
      <Button variant="ghost" size={size} onClick={() => void generate()} disabled={disabled || loading} title="Create a context document from this chat, files and screen">
        {loading ? <Loader2 className="animate-spin" /> : <Sparkles />} Generate context
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Conversation context"
        description="A summary of this chat, attached files and screen, ready to share or paste into another chat."
        width="max-w-3xl"
        footer={
          markdown ? (
            <>
              <CopyButton text={markdown} label="Copy" className="h-8 px-3 text-[13px]" />
              <Button size="sm" onClick={download}>
                <Download /> Download .md
              </Button>
            </>
          ) : null
        }
      >
        {loading ? (
          <div className="flex items-center gap-2 py-10 text-[13px] text-muted">
            <Loader2 className="size-4 animate-spin" /> Reading the conversation and files…
          </div>
        ) : error ? (
          <Alert>{error}</Alert>
        ) : markdown ? (
          <Markdown text={markdown} />
        ) : null}
      </Dialog>
    </>
  );
}
