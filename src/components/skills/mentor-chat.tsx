"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { GraduationCap, RotateCcw } from "lucide-react";
import { Alert, Button, EmptyState, Select } from "@/components/ui";
import { ChatComposer, ChatMessages } from "@/components/copilot/chat-panel";
import { useCopilotChat } from "@/components/copilot/use-chat";
import { GenerateContextButton, useAttachments } from "@/components/copilot/attachments";
import { readApiError } from "@/lib/utils";

interface MentorExpert {
  slug: string;
  name: string;
  role: string;
  specialization: string;
}

/** Learning conversations with an expert, without screen sharing. */
export function MentorChat({ experts, aiConfigured }: { experts: MentorExpert[]; aiConfigured: boolean }) {
  const [slug, setSlug] = useState(experts[0].slug);
  const expert = experts.find((e) => e.slug === slug) ?? experts[0];
  const sessionRef = useRef<{ slug: string; id: string } | null>(null);

  const ensureSession = useCallback(async () => {
    if (sessionRef.current?.slug === slug) return sessionRef.current.id;
    const res = await fetch("/api/copilot/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expertSlug: slug, mode: "mentor" }),
    });
    if (!res.ok) throw new Error(await readApiError(res));
    const { session } = (await res.json()) as { session: { id: string } };
    sessionRef.current = { slug, id: session.id };
    return session.id;
  }, [slug]);

  const chat = useCopilotChat({ ensureSession });
  const attachments = useAttachments(ensureSession);

  const endSession = useCallback((keepalive = false) => {
    const s = sessionRef.current;
    sessionRef.current = null;
    if (s) {
      void fetch(`/api/copilot/sessions/${s.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ end: true }),
        keepalive,
      }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onHide = () => endSession(true);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      endSession(true);
    };
  }, [endSession]);

  function switchExpert(next: string) {
    endSession();
    chat.reset();
    attachments.reset();
    setSlug(next);
  }

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col md:h-dvh">
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-surface px-4 py-2 md:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
            <GraduationCap className="size-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-[14px] font-semibold">Skill Enhancement</h1>
            <p className="truncate text-[12px] text-muted">Learn strategies and methods from {expert.name}, using your company’s own knowledge.</p>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Select value={slug} onChange={(e) => switchExpert(e.target.value)} className="min-w-0 flex-1 sm:w-[200px] sm:flex-none" aria-label="Expert">
            {experts.map((e) => (
              <option key={e.slug} value={e.slug}>{e.name}</option>
            ))}
          </Select>
          <GenerateContextButton
            size="md"
            title={`${expert.name} mentor`}
            getSessionId={() => (sessionRef.current?.slug === slug ? sessionRef.current.id : null)}
            disabled={(!chat.messages.length && !attachments.files.length) || chat.streaming}
          />
          <Button
            variant="ghost"
            onClick={() => {
              endSession();
              chat.reset();
              attachments.reset();
            }}
            disabled={(!chat.messages.length && !attachments.files.length) || chat.streaming}
          >
            <RotateCcw /> New conversation
          </Button>
        </div>
      </header>

      {!aiConfigured ? (
        <Alert tone="warn" className="m-4 mb-0">
          AI is not configured on this server. An administrator needs to set <code className="font-mono">ANTHROPIC_API_KEY</code>.
        </Alert>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
        <div className="mx-auto max-w-3xl px-6 py-8">
          <ChatMessages
            messages={chat.messages}
            empty={
              <EmptyState
                className="pt-24"
                icon={<GraduationCap />}
                title={`Learn with ${expert.name}`}
                description={`Ask about concepts, strategies or a mistake you want to understand. ${expert.name} explains like an experienced ${expert.role.toLowerCase()} and follows your company’s methods.`}
              />
            }
          />
        </div>
      </div>
      <div className="shrink-0 border-t border-line bg-surface">
        <div className="mx-auto max-w-3xl px-6 py-4">
          <ChatComposer
            onSend={(text) => void chat.send(text)}
            onStop={chat.stop}
            streaming={chat.streaming}
            placeholder={`Ask ${expert.name} to explain something…`}
            attachments={attachments}
          />
        </div>
      </div>
    </div>
  );
}
