"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, BookOpen, Monitor, Paperclip, Square } from "lucide-react";
import { ATTACH_ACCEPT, AttachmentChips, type AttachmentsState } from "./attachments";
import { Markdown } from "./markdown";
import type { UiChatMessage } from "./use-chat";
import { cn } from "@/lib/utils";

export function ChatMessages({ messages, compact, empty }: { messages: UiChatMessage[]; compact?: boolean; empty?: React.ReactNode }) {
  const endRef = useRef<HTMLDivElement>(null);
  const last = messages[messages.length - 1];
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, last?.content]);

  if (messages.length === 0) return <>{empty}</>;
  return (
    <div className={cn("flex flex-col", compact ? "gap-3" : "gap-5")}>
      {messages.map((m) =>
        m.role === "user" ? (
          <div key={m.id} className="flex flex-col items-end gap-1 animate-fade-in">
            <div className="max-w-[88%] whitespace-pre-wrap rounded-lg bg-subtle px-3 py-2 text-[13.5px] text-ink">{m.content}</div>
            {m.usedScreen ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-faint">
                <Monitor className="size-3" /> with current screen
              </span>
            ) : null}
          </div>
        ) : (
          <div key={m.id} className="animate-fade-in">
            {m.pending && !m.content ? (
              <div className="flex items-center gap-2 text-[12.5px] text-muted">
                <span className="size-1.5 rounded-full bg-accent animate-pulse-dot" />
                Thinking…
              </div>
            ) : null}
            {m.content ? <Markdown text={m.content} /> : null}
            {m.error ? <p className="mt-1 text-[12.5px] text-bad">{m.error}</p> : null}
            {m.sources && m.sources.length ? (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {m.sources.map((s) => (
                  <span key={s} className="inline-flex items-center gap-1 rounded-sm border border-line px-1.5 py-px text-[11px] text-muted" title="Company knowledge consulted">
                    <BookOpen className="size-3" />
                    {s}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ),
      )}
      <div ref={endRef} />
    </div>
  );
}

export function ChatComposer({
  onSend,
  onStop,
  streaming,
  placeholder = "Ask a question…",
  screenAvailable,
  initialValue,
  autoFocusKey,
  compact,
  attachments,
}: {
  onSend: (text: string, includeScreen: boolean) => void;
  onStop: () => void;
  streaming: boolean;
  placeholder?: string;
  screenAvailable?: boolean;
  initialValue?: string;
  autoFocusKey?: number;
  compact?: boolean;
  /** Enables the "Add file" button; the AI reads attached files for the rest of the session. */
  attachments?: AttachmentsState;
}) {
  const [value, setValue] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [includeScreen, setIncludeScreen] = useState(true);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (initialValue !== undefined && autoFocusKey) {
      setValue(initialValue);
      requestAnimationFrame(() => {
        ref.current?.focus();
        ref.current?.setSelectionRange(initialValue.length, initialValue.length);
      });
    }
  }, [initialValue, autoFocusKey]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, compact ? 96 : 160) + "px";
  }, [value, compact]);

  function submit() {
    if (!value.trim() || streaming) return;
    onSend(value, Boolean(screenAvailable && includeScreen));
    setValue("");
  }

  return (
    <div className="rounded-lg border border-line bg-surface shadow-card transition-colors focus-within:border-accent focus-within:ring-3 focus-within:ring-accent/12">
      {attachments ? <AttachmentChips state={attachments} /> : null}
      <textarea
        ref={ref}
        rows={1}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={placeholder}
        className="block w-full resize-none bg-transparent px-3 pt-2.5 text-[13.5px] leading-relaxed text-ink placeholder:text-faint focus:outline-none"
        aria-label="Message"
      />
      <div className="flex items-center justify-between px-2 pb-2 pt-1">
        <div className="flex items-center gap-1">
        {attachments ? (
          <>
            <input
              ref={fileRef}
              type="file"
              accept={ATTACH_ACCEPT}
              multiple
              className="hidden"
              onChange={(e) => {
                for (const f of Array.from(e.target.files ?? [])) void attachments.upload(f);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11.5px] font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
              title="Attach a file (PDF, Word, text, CSV, JSON). The AI reads it for this whole conversation."
            >
              <Paperclip className="size-3.5" />
              {compact ? null : "File"}
            </button>
          </>
        ) : null}
        {screenAvailable ? (
          <button
            type="button"
            onClick={() => setIncludeScreen((v) => !v)}
            className={cn(
              "inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11.5px] font-medium transition-colors",
              includeScreen ? "bg-accent-soft text-accent" : "text-muted hover:bg-hover",
            )}
            aria-pressed={includeScreen}
            title="Attach the current screen to this question"
          >
            <Monitor className="size-3.5" />
            Screen
          </button>
        ) : null}
        </div>
        {streaming ? (
          <button type="button" onClick={onStop} className="flex size-7 items-center justify-center rounded-md bg-ink text-white" aria-label="Stop">
            <Square className="size-3 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            onClick={submit}
            disabled={!value.trim()}
            className="flex size-7 items-center justify-center rounded-md bg-accent text-white transition-opacity disabled:opacity-35"
            aria-label="Send"
          >
            <ArrowUp className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
}
