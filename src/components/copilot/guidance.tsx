"use client";

import { useState } from "react";
import { BookOpen, ChevronRight, MessageSquareText, MousePointerClick } from "lucide-react";
import { CopyButton } from "./markdown";
import { cn, formatTime } from "@/lib/utils";

export interface UiSuggestion {
  id: string;
  priority: "info" | "suggestion" | "important";
  title: string;
  message: string;
  steps: string[];
  ui_elements: { label: string; location: string }[];
  rationale: string;
  suggested_message: string | null;
  knowledge_used: string[];
  follow_up_questions: string[];
  created_at: string;
}

export interface UiObservation {
  application: string;
  section: string;
  activity: string;
  summary: string;
  observed_facts: string[];
  created_at: string;
}

const PRIORITY = {
  important: { label: "Important", dot: "bg-bad", text: "text-bad" },
  suggestion: { label: "Suggestion", dot: "bg-accent", text: "text-accent" },
  info: { label: "Tip", dot: "bg-faint", text: "text-muted" },
} as const;

export function SuggestionCard({
  s,
  defaultOpen,
  onAsk,
  compact,
}: {
  s: UiSuggestion;
  defaultOpen?: boolean;
  onAsk?: (s: UiSuggestion) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(Boolean(defaultOpen));
  const p = PRIORITY[s.priority] ?? PRIORITY.suggestion;
  return (
    <article className={cn("rounded-lg border border-line bg-surface shadow-card animate-fade-in", s.priority === "important" && "border-l-2 border-l-bad")}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-start gap-2.5 px-3.5 pb-2 pt-3 text-left"
        aria-expanded={open}
      >
        <span className={cn("mt-[7px] size-1.5 shrink-0 rounded-full", p.dot)} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-[11.5px]">
            <span className={cn("font-medium", p.text)}>{p.label}</span>
            <span className="text-faint">{formatTime(s.created_at)}</span>
          </span>
          <span className="mt-0.5 block text-[13.5px] font-semibold leading-snug text-ink">{s.title}</span>
        </span>
        <ChevronRight className={cn("mt-1 size-4 shrink-0 text-faint transition-transform", open && "rotate-90")} />
      </button>

      <div className="px-3.5 pb-3 pl-[30px]">
        <p className={cn("text-[13px] leading-relaxed text-ink-2", !open && "line-clamp-2")}>{s.message}</p>

        {open ? (
          <div className="mt-3 flex flex-col gap-3">
            {s.steps.length ? (
              <ol className="flex flex-col gap-1.5">
                {s.steps.map((step, i) => (
                  <li key={i} className="flex gap-2 text-[13px] leading-relaxed text-ink-2">
                    <span className="mt-[2px] flex size-[18px] shrink-0 items-center justify-center rounded-full bg-subtle text-[10.5px] font-semibold text-muted">
                      {i + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            ) : null}

            {s.ui_elements.length ? (
              <div className="flex flex-col gap-1">
                <span className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-[0.05em] text-faint">
                  <MousePointerClick className="size-3" /> On screen
                </span>
                <ul className="flex flex-col gap-0.5">
                  {s.ui_elements.map((u, i) => (
                    <li key={i} className="text-[12.5px] text-ink-2">
                      <span className="rounded-sm bg-accent-soft px-1 py-px font-medium text-accent">{u.label}</span>
                      {u.location ? <span className="text-muted"> — {u.location}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {s.suggested_message ? (
              <div className="rounded-md border border-accent-line bg-accent-soft/40 p-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-medium uppercase tracking-[0.05em] text-accent">Suggested reply</span>
                  <CopyButton text={s.suggested_message} />
                </div>
                <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink">{s.suggested_message}</p>
              </div>
            ) : null}

            {s.rationale ? (
              <p className="text-[12.5px] leading-relaxed text-muted">
                <span className="font-medium text-ink-2">Why: </span>
                {s.rationale}
              </p>
            ) : null}

            {(s.knowledge_used.length || onAsk) && !compact ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {s.knowledge_used.map((k) => (
                    <span key={k} className="inline-flex items-center gap-1 rounded-sm border border-line px-1.5 py-px text-[11px] text-muted" title="Based on company knowledge">
                      <BookOpen className="size-3" />
                      {k}
                    </span>
                  ))}
                </div>
                {onAsk ? (
                  <button
                    type="button"
                    onClick={() => onAsk(s)}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-accent hover:text-accent-hover"
                  >
                    <MessageSquareText className="size-3.5" /> Ask about this
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function FollowUpQuestions({ questions, onAnswer, compact }: {
  questions: string[];
  onAnswer: (question: string, answer: string) => void;
  compact?: boolean;
}) {
  if (!questions.length) return null;
  return (
    <div className="rounded-lg border border-accent-line bg-accent-soft/40 p-3.5 animate-fade-in">
      <p className="text-[12px] font-medium text-accent">The copilot needs a bit more context</p>
      <div className="mt-2 flex flex-col gap-2.5">
        {questions.map((q) => (
          <FollowUp key={q} question={q} onAnswer={onAnswer} compact={compact} />
        ))}
      </div>
    </div>
  );
}

function FollowUp({ question, onAnswer, compact }: { question: string; onAnswer: (q: string, a: string) => void; compact?: boolean }) {
  const [value, setValue] = useState("");
  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onAnswer(question, value.trim());
      }}
    >
      <label className="text-[13px] text-ink">{question}</label>
      <div className="flex gap-1.5">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Your answer"
          className={cn(
            "h-7 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-[12.5px] placeholder:text-faint focus:border-accent focus:outline-none",
            compact && "h-7",
          )}
        />
        <button type="submit" disabled={!value.trim()} className="h-7 rounded-md bg-accent px-2.5 text-[12px] font-medium text-white disabled:opacity-40">
          Answer
        </button>
      </div>
    </form>
  );
}
