"use client";

import { useCallback, useRef, useState } from "react";
import { readApiError } from "@/lib/utils";

export interface UiChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  usedScreen?: boolean;
  sources?: string[];
  pending?: boolean;
  error?: string;
}

/**
 * Streams chat answers from /api/copilot/chat (NDJSON). `ensureSession` lazily
 * creates the copilot session; `getFrame` returns the current screen, if shared.
 */
export function useCopilotChat({ ensureSession, getFrame }: {
  ensureSession: () => Promise<string>;
  getFrame?: () => Promise<string | null>;
}) {
  const [messages, setMessages] = useState<UiChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const update = (id: string, patch: (m: UiChatMessage) => Partial<UiChatMessage>) =>
    setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, ...patch(m) } : m)));

  const send = useCallback(
    async (text: string, opts: { includeScreen?: boolean } = {}) => {
      const question = text.trim();
      if (!question || abortRef.current) return;
      const frame = opts.includeScreen && getFrame ? await getFrame() : null;
      const userId = crypto.randomUUID();
      const botId = crypto.randomUUID();
      setMessages((ms) => [
        ...ms,
        { id: userId, role: "user", content: question, usedScreen: Boolean(frame) },
        { id: botId, role: "assistant", content: "", pending: true },
      ]);
      setStreaming(true);
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      try {
        const sessionId = await ensureSession();
        const res = await fetch("/api/copilot/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, message: question, image: frame }),
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) {
          update(botId, () => ({ pending: false, error: res.ok ? "No response." : "" }));
          if (!res.ok) {
            const msg = await readApiError(res);
            update(botId, () => ({ error: msg }));
          }
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let nl: number;
          while ((nl = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            if (!line) continue;
            const evt = JSON.parse(line) as { type: string; text?: string; sources?: string[]; message?: string };
            if (evt.type === "text") update(botId, (m) => ({ content: m.content + (evt.text ?? ""), pending: false }));
            else if (evt.type === "done") update(botId, () => ({ sources: evt.sources ?? [], pending: false }));
            else if (evt.type === "error") update(botId, () => ({ error: evt.message ?? "Something went wrong.", pending: false }));
          }
        }
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          update(botId, () => ({ error: err instanceof Error ? err.message : "Connection lost.", pending: false }));
        }
      } finally {
        update(botId, () => ({ pending: false }));
        abortRef.current = null;
        setStreaming(false);
      }
    },
    [ensureSession, getFrame],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);
  const reset = useCallback(() => {
    abortRef.current?.abort();
    setMessages([]);
  }, []);

  return { messages, streaming, send, stop, reset };
}
