"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Eye,
  ImagePlus,
  Lightbulb,
  Monitor,
  MonitorOff,
  MonitorUp,
  PictureInPicture2,
  RotateCcw,
  ScanEye,
  ShieldCheck,
  Sparkles,
  MessageSquare,
} from "lucide-react";
import { Alert, Badge, Button, EmptyState, Segmented, Select } from "@/components/ui";
import { cn, readApiError } from "@/lib/utils";
import { SENSITIVITY, type Sensitivity } from "./frame-diff";
import { hasNativeScreenCapture, type AnalyzeTrigger, type ObserverPhase, useScreenObserver } from "./use-screen-observer";
import { useCopilotChat } from "./use-chat";
import { ChatComposer, ChatMessages } from "./chat-panel";
import { FollowUpQuestions, SuggestionCard, type UiObservation, type UiSuggestion } from "./guidance";
import { CompactPortal, useCompactWindow } from "./compact-window";
import { imageFileToDataUrl } from "./screenshot";
import { GenerateContextButton, useAttachments } from "./attachments";

export interface WorkspaceExpert {
  slug: string;
  name: string;
  professionalRole: string;
  specialization: string;
  department: string;
}

const PHASE_LABEL: Record<ObserverPhase, string> = {
  watching: "Watching for changes",
  settling: "Change detected · waiting for the screen to settle",
  cooldown: "Change detected · analysing shortly",
  analyzing: "Analysing screen…",
  paused: "Paused briefly",
};

function useNow(interval = 5000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(id);
  }, [interval]);
  return now;
}

function ago(ts: number | null, now: number) {
  if (!ts) return null;
  const s = Math.max(0, Math.round((now - ts) / 1000));
  return s < 10 ? "just now" : s < 60 ? `${s}s ago` : `${Math.round(s / 60)} min ago`;
}

export function CopilotWorkspace({
  expert,
  knowledgeCount,
  aiConfigured,
  isAdmin,
}: {
  expert: WorkspaceExpert;
  knowledgeCount: number;
  aiConfigured: boolean;
  isAdmin: boolean;
}) {
  const [sensitivity, setSensitivity] = useState<Sensitivity>("balanced");
  const [goal, setGoal] = useState("");
  const [savedGoal, setSavedGoal] = useState("");
  const [suggestions, setSuggestions] = useState<UiSuggestion[]>([]);
  const [observation, setObservation] = useState<UiObservation | null>(null);
  const [followUps, setFollowUps] = useState<string[]>([]);
  const [answered, setAnswered] = useState<string[]>([]);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [lastAnalyzedAt, setLastAnalyzedAt] = useState<number | null>(null);
  const [lastOutcome, setLastOutcome] = useState<"recommended" | "quiet" | "duplicate" | "unrelated" | null>(null);
  const [analysisCount, setAnalysisCount] = useState(0);
  const [tab, setTab] = useState<"guidance" | "chat">("guidance");
  const [composerSeed, setComposerSeed] = useState<{ text: string; key: number }>({ text: "", key: 0 });
  const [showFacts, setShowFacts] = useState(false);
  // Phones and most tablets cannot share their screen from a browser; they upload screenshots instead.
  const [canShare, setCanShare] = useState(true);
  const [inApp, setInApp] = useState(false);
  useEffect(() => {
    const ok = hasNativeScreenCapture() || !!navigator.mediaDevices?.getDisplayMedia;
    setCanShare(ok);
    setInApp(hasNativeScreenCapture());
  }, []);
  const now = useNow();

  const sessionRef = useRef<string | null>(null);
  const sessionPromise = useRef<Promise<string> | null>(null);
  const analyzeAbort = useRef<AbortController | null>(null);
  const goalRef = useRef(goal);
  goalRef.current = goal;

  useEffect(() => {
    const saved = localStorage.getItem("copilot.sensitivity") as Sensitivity | null;
    if (saved && saved in SENSITIVITY) setSensitivity(saved);
  }, []);

  const ensureSession = useCallback(async (): Promise<string> => {
    if (sessionRef.current) return sessionRef.current;
    sessionPromise.current ??= (async () => {
      const res = await fetch("/api/copilot/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expertSlug: expert.slug, mode: "screen", goal: goalRef.current }),
      });
      if (!res.ok) throw new Error(await readApiError(res));
      const { session } = (await res.json()) as { session: { id: string } };
      sessionRef.current = session.id;
      setSavedGoal(goalRef.current);
      return session.id;
    })().finally(() => {
      sessionPromise.current = null;
    });
    return sessionPromise.current;
  }, [expert.slug]);

  const endSession = useCallback((keepalive = false) => {
    const id = sessionRef.current;
    if (!id) return;
    sessionRef.current = null;
    void fetch(`/api/copilot/sessions/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ end: true }),
      keepalive,
    }).catch(() => {});
  }, []);

  // End the session when the employee leaves the page.
  useEffect(() => {
    const onHide = () => endSession(true);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      endSession(true);
    };
  }, [endSession]);

  // Flag new guidance in the tab title while the employee works elsewhere.
  const baseTitle = useRef<string>("");
  useEffect(() => {
    baseTitle.current = document.title;
    const onVis = () => {
      if (!document.hidden) document.title = baseTitle.current;
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const onAnalyze = useCallback(
    async (frame: string, trigger: AnalyzeTrigger): Promise<void | "backoff"> => {
      let sessionId: string;
      try {
        sessionId = await ensureSession();
      } catch (err) {
        setAnalysisError(err instanceof Error ? err.message : "Could not start a session.");
        return "backoff";
      }
      const ctrl = new AbortController();
      analyzeAbort.current = ctrl;
      try {
        const res = await fetch("/api/copilot/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, image: frame, trigger }),
          signal: ctrl.signal,
        });
        if (!res.ok) {
          if (res.status === 409) return;
          setAnalysisError(await readApiError(res));
          return res.status === 429 || res.status >= 500 ? "backoff" : undefined;
        }
        const data = (await res.json()) as {
          observation: UiObservation;
          suggestion: UiSuggestion | null;
          suppressed: "duplicate" | null;
          relevant: boolean;
          followUpQuestions: string[];
          refused: boolean;
        };
        setAnalysisError(data.refused ? "This screen could not be analysed." : null);
        setObservation(data.observation);
        setLastAnalyzedAt(Date.now());
        setAnalysisCount((n) => n + 1);
        setLastOutcome(data.suggestion ? "recommended" : data.suppressed ? "duplicate" : data.relevant ? "quiet" : "unrelated");
        if (data.followUpQuestions.length) setFollowUps(data.followUpQuestions);
        if (data.suggestion) {
          setSuggestions((prev) => [data.suggestion!, ...prev]);
          if (document.hidden) document.title = `● New guidance · ${baseTitle.current}`;
          // Android app: the employee is in another app, so show the tip as a notification.
          window.CopilotAndroid?.notify(data.suggestion.title, data.suggestion.message);
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
        setAnalysisError("Lost connection to the server. Retrying shortly.");
        return "backoff";
      } finally {
        if (analyzeAbort.current === ctrl) analyzeAbort.current = null;
      }
    },
    [ensureSession],
  );

  const onEnded = useCallback(() => {
    // Stop immediately: cancel any analysis that is still in flight.
    analyzeAbort.current?.abort();
    analyzeAbort.current = null;
  }, []);

  const observer = useScreenObserver({ sensitivity, onAnalyze, onEnded });
  const live = observer.status === "live";

  // Uploaded screenshot (phones, or anyone who prefers not to share live).
  const [lastShot, setLastShot] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastShotRef = useRef<string | null>(null);
  lastShotRef.current = lastShot;
  const { captureFrame } = observer;
  const getFrame = useCallback(async () => (live ? captureFrame() : lastShotRef.current), [live, captureFrame]);
  const hasScreen = live || lastShot !== null;

  async function onScreenshot(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setAnalysisError(null);
    try {
      const dataUrl = await imageFileToDataUrl(file);
      setLastShot(dataUrl);
      setTab("guidance");
      await onAnalyze(dataUrl, "manual");
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : "Could not read this image.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const chat = useCopilotChat({ ensureSession, getFrame });
  const attachments = useAttachments(ensureSession);
  const compact = useCompactWindow(`${expert.name} · Copilot`);

  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = observer.stream;
  }, [observer.stream]);

  async function saveGoal() {
    if (goal === savedGoal) return;
    setSavedGoal(goal);
    if (!sessionRef.current) return;
    await fetch(`/api/copilot/sessions/${sessionRef.current}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ goal }),
    }).catch(() => {});
  }

  function answerFollowUp(question: string, answer: string) {
    setAnswered((a) => [...a, question]);
    setTab("chat");
    void chat.send(`Regarding your question “${question}”: ${answer}`, { includeScreen: live });
  }

  function askAbout(s: UiSuggestion) {
    setTab("chat");
    setComposerSeed({ text: `About “${s.title}”: `, key: Date.now() });
  }

  function newSession() {
    endSession();
    chat.reset();
    attachments.reset();
    setSuggestions([]);
    setObservation(null);
    setFollowUps([]);
    setAnswered([]);
    setAnalysisError(null);
    setLastAnalyzedAt(null);
    setLastOutcome(null);
    setAnalysisCount(0);
    setLastShot(null);
  }

  const openFollowUps = followUps.filter((q) => !answered.includes(q));
  const hasHistory = suggestions.length > 0 || chat.messages.length > 0 || observation !== null || attachments.files.length > 0;

  const statusLine = (() => {
    if (!live) return null;
    if (observer.phase === "analyzing") return PHASE_LABEL.analyzing;
    if (observer.phase !== "watching") return PHASE_LABEL[observer.phase];
    if (lastOutcome === "quiet") return `Nothing needs your attention · checked ${ago(lastAnalyzedAt, now)}`;
    if (lastOutcome === "duplicate") return `No new advice · checked ${ago(lastAnalyzedAt, now)}`;
    if (lastOutcome === "unrelated") return `Screen not related to ${expert.name.replace(/ Expert$/, "")} · checked ${ago(lastAnalyzedAt, now)}`;
    return PHASE_LABEL.watching;
  })();

  const shareButton = live ? (
    <Button variant="danger" onClick={observer.stop}>
      <MonitorOff /> Stop sharing
    </Button>
  ) : (
    <Button variant="primary" onClick={observer.start} loading={observer.status === "requesting"} disabled={!aiConfigured}>
      <MonitorUp /> Share screen
    </Button>
  );

  const goalInput = (
    <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 shadow-card focus-within:border-accent">
      <span className="shrink-0 text-[12px] font-medium text-muted">Goal</span>
      <input
        value={goal}
        onChange={(e) => setGoal(e.target.value)}
        onBlur={saveGoal}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget.blur())}
        maxLength={500}
        placeholder={
          expert.slug === "sales"
            ? "e.g. Close the annual plan with this customer"
            : "e.g. Generate leads for the winter offer, budget ₹2,000/day"
        }
        className="h-9 min-w-0 flex-1 bg-transparent text-[13px] placeholder:text-faint focus:outline-none"
      />
      {goal !== savedGoal ? <span className="text-[11px] text-faint">Press Enter to save</span> : null}
    </div>
  );

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col md:h-dvh">
      {/* Header */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-surface px-4 py-2 md:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
            <Sparkles className="size-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-[14px] font-semibold">{expert.name}</h1>
              <Badge tone="outline">{expert.department}</Badge>
            </div>
            <p className="truncate text-[12px] text-muted">
              {expert.professionalRole} · {expert.specialization}
            </p>
          </div>
        </div>
        <div className={cn("flex min-w-0 flex-wrap items-center gap-2", !canShare && "hidden")}>
          <label className="sr-only" htmlFor="sensitivity">Sensitivity</label>
          <Select
            id="sensitivity"
            value={sensitivity}
            onChange={(e) => {
              const v = e.target.value as Sensitivity;
              setSensitivity(v);
              localStorage.setItem("copilot.sensitivity", v);
            }}
            className="h-8 w-[132px] text-[12.5px]"
            title={SENSITIVITY[sensitivity].description}
          >
            {(Object.keys(SENSITIVITY) as Sensitivity[]).map((k) => (
              <option key={k} value={k}>
                {SENSITIVITY[k].label}
              </option>
            ))}
          </Select>
          <Button
            variant="secondary"
            className={cn(inApp && "hidden")}
            onClick={compact.win ? compact.close : compact.open}
            title={
              compact.alwaysOnTop
                ? "Open a compact window that stays on top of other windows"
                : "Open a compact window (your browser cannot keep it on top of other windows)"
            }
          >
            <PictureInPicture2 /> {compact.win ? "Close compact view" : "Compact view"}
          </Button>
          {shareButton}
        </div>
      </header>

      {!aiConfigured ? (
        <Alert tone="warn" className="m-4 mb-0">
          AI is not configured on this server. An administrator needs to set <code className="font-mono">ANTHROPIC_API_KEY</code> in the server environment.
        </Alert>
      ) : null}

      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void onScreenshot(e.target.files?.[0])} />

      {!canShare ? (
        <div className="flex shrink-0 flex-col gap-2.5 border-b border-line bg-subtle px-4 py-3">
          {goalInput}
          <div className="flex items-center gap-3">
            <Button variant="primary" onClick={() => fileRef.current?.click()} loading={uploading} disabled={!aiConfigured}>
              <ImagePlus /> {lastShot ? "Upload another" : "Upload screenshot"}
            </Button>
            {lastShot ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={lastShot} alt="Your latest screenshot" className="h-10 w-auto max-w-16 rounded border border-line object-cover object-top" />
            ) : null}
            <span className="min-w-0 flex-1 text-[12px] text-muted">
              {uploading
                ? "Analysing your screenshot…"
                : lastAnalyzedAt
                  ? `${
                      lastOutcome === "quiet"
                        ? "Looks good, nothing to change"
                        : lastOutcome === "duplicate"
                          ? "No new advice"
                          : lastOutcome === "unrelated"
                            ? `Not related to ${expert.name.replace(/ Expert$/, "")}`
                            : "New guidance below"
                    } · ${ago(lastAnalyzedAt, now)}`
                  : null}
            </span>
          </div>
          <p className="text-[12px] leading-relaxed text-muted">
            Phone browsers can’t share the screen live. Take a screenshot
            {expert.slug === "meta-ads" ? " of Meta Ads Manager" : expert.slug === "google-ads" ? " of Google Ads" : " of your customer conversation"} and upload it.
            {" "}{expert.name} reviews it and remembers earlier screenshots in this session.
          </p>
        </div>
      ) : null}

      <div
        className={cn(
          "grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-1 xl:grid-cols-[minmax(0,1fr)_440px]",
          canShare ? "grid-rows-[minmax(0,1fr)_minmax(0,1fr)]" : "grid-rows-1",
        )}
      >
        {/* Left: shared screen */}
        <section className={cn("flex min-h-0 flex-col gap-3 overflow-y-auto p-4 scrollbar-thin md:p-5", !canShare && "hidden")}>
          {goalInput}

          <div className={cn("relative flex min-h-[320px] flex-1 overflow-hidden rounded-lg border", live ? "border-ink/10 bg-[#111113]" : "border-dashed border-line-strong bg-surface")}>
            {live ? (
              <>
                {observer.stream ? (
                  <video ref={videoRef} autoPlay muted playsInline className="absolute inset-0 size-full object-contain" />
                ) : observer.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={observer.preview} alt="Shared phone screen" className="absolute inset-0 size-full object-contain" />
                ) : (
                  <div className="m-auto max-w-xs px-6 text-center text-[13px] leading-relaxed text-white/80">
                    Sharing is on. Now open {expert.slug === "meta-ads" ? "Meta Ads Manager" : expert.slug === "google-ads" ? "Google Ads" : "your customer chat"} or any app.
                    {" "}{expert.name} watches it and sends new tips as notifications. Tap a tip to come back here.
                  </div>
                )}
                <div className="absolute left-3 top-3 flex items-center gap-2 rounded-md bg-black/60 px-2.5 py-1.5 text-[12px] text-white backdrop-blur-sm">
                  <span className={cn("size-2 rounded-full", observer.phase === "analyzing" ? "bg-amber-400 animate-pulse-dot" : "bg-emerald-400")} />
                  <span className="font-medium">Live</span>
                  <span className="text-white/70">· {statusLine}</span>
                </div>
                <div className="absolute right-3 top-3">
                  <Button size="sm" variant="secondary" onClick={observer.analyzeNow} disabled={observer.phase === "analyzing"}>
                    <ScanEye /> Analyze now
                  </Button>
                </div>
              </>
            ) : (
              <div className="m-auto max-w-md px-6 py-10 text-center">
                <div className="mx-auto mb-4 flex size-10 items-center justify-center rounded-lg border border-line bg-surface text-muted shadow-card">
                  <Monitor className="size-5" />
                </div>
                <h2 className="text-[15px] font-semibold">Share your screen to get live guidance</h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
                  {inApp ? "Tap Share screen, allow it, then switch to the app where you are working" : "Choose the browser tab or window where you are working"}
                  {expert.slug === "meta-ads" ? " in Meta Ads Manager" : expert.slug === "google-ads" ? " in Google Ads" : " with your customer conversation"}.
                  {" "}{expert.name} watches for meaningful changes and suggests improvements as you work.
                </p>
                <div className="mt-5 flex flex-col items-center gap-2">
                  {shareButton}
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={uploading || !aiConfigured}
                    className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-accent hover:text-accent-hover disabled:opacity-50"
                  >
                    <ImagePlus className="size-3.5" /> {uploading ? "Analysing screenshot…" : "Or upload a screenshot"}
                  </button>
                </div>
                {observer.error ? <Alert className="mt-4 text-left">{observer.error}</Alert> : null}
                <div className="mt-6 flex items-start gap-2 rounded-md bg-subtle px-3 py-2.5 text-left text-[12px] leading-relaxed text-muted">
                  <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-good" />
                  <span>
                    Only what you choose to share is analysed, and only while sharing is on. Screenshots are sent to the AI for analysis and are
                    never stored. You can stop at any time.
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Current understanding */}
          <div className="rounded-lg border border-line bg-surface px-4 py-3 shadow-card">
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-[11.5px] font-medium uppercase tracking-[0.05em] text-faint">
                <Eye className="size-3.5" /> Current context
              </span>
              <span className="text-[11.5px] text-faint">
                {lastAnalyzedAt ? `Updated ${ago(lastAnalyzedAt, now)} · ${analysisCount} ${analysisCount === 1 ? "analysis" : "analyses"}` : null}
              </span>
            </div>
            {observation ? (
              <div className="mt-1.5">
                <p className="text-[13px] font-medium text-ink">
                  {[observation.application, observation.section].filter(Boolean).join(" · ") || "Unrecognised screen"}
                </p>
                <p className="mt-0.5 text-[13px] text-ink-2">{observation.summary || observation.activity}</p>
                {observation.observed_facts.length ? (
                  <div className="mt-2">
                    <button type="button" onClick={() => setShowFacts((v) => !v)} className="text-[12px] font-medium text-muted hover:text-ink">
                      {showFacts ? "Hide" : "Show"} what the copilot can see ({observation.observed_facts.length})
                    </button>
                    {showFacts ? (
                      <ul className="mt-1.5 flex list-disc flex-col gap-0.5 pl-4 text-[12.5px] text-muted marker:text-faint">
                        {observation.observed_facts.map((f, i) => (
                          <li key={i}>{f}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="mt-1.5 text-[13px] text-muted">
                {live ? "Reading your screen…" : "The copilot’s understanding of your current screen will appear here."}
              </p>
            )}
          </div>
        </section>

        {/* Right: assistance */}
        <aside className="flex min-h-0 flex-col border-t border-line bg-surface lg:border-l lg:border-t-0">
          <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-y-1 border-b border-line px-4 py-1.5">
            <Segmented
              value={tab}
              onChange={setTab}
              options={[
                {
                  value: "guidance",
                  label: (
                    <>
                      <Lightbulb /> Guidance
                      {suggestions.length ? <span className="text-faint">{suggestions.length}</span> : null}
                    </>
                  ),
                },
                { value: "chat", label: (<><MessageSquare /> Chat</>) },
              ]}
            />
            <div className="flex items-center">
            <GenerateContextButton
              title={expert.name}
              getSessionId={() => sessionRef.current}
              disabled={!hasHistory || chat.streaming}
            />
            <Button variant="ghost" size="sm" onClick={newSession} disabled={live || !hasHistory} title={live ? "Stop sharing to start a new session" : "Clear and start a new session"}>
              <RotateCcw /> New session
            </Button>
            </div>
          </div>

          {tab === "guidance" ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-4 scrollbar-thin">
              <div className="flex flex-col gap-3">
                {analysisError ? <Alert>{analysisError}</Alert> : null}
                <FollowUpQuestions questions={openFollowUps} onAnswer={answerFollowUp} />
                {suggestions.map((s, i) => (
                  <SuggestionCard key={s.id} s={s} defaultOpen={i === 0} onAsk={askAbout} />
                ))}
                {suggestions.length === 0 && !analysisError ? (
                  <EmptyState
                    icon={<Lightbulb />}
                    title={live ? "Watching your work" : "No guidance yet"}
                    description={
                      live
                        ? "Recommendations appear here when the copilot spots something worth your attention. Use “Analyze now” for an immediate review."
                        : canShare
                          ? "Start sharing your screen. Recommendations will appear here as you work."
                          : "Upload a screenshot of the screen you are working on. Recommendations will appear here."
                    }
                  />
                ) : null}
                {knowledgeCount === 0 ? (
                  <p className="flex items-start gap-1.5 px-1 text-[12px] text-muted">
                    <BookOpen className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                      No company knowledge has been added for this expert yet, so guidance uses general expertise only.
                      {isAdmin ? (
                        <>
                          {" "}
                          <Link href={`/knowledge/${expert.slug}`} className="font-medium text-accent hover:underline">Add knowledge</Link>
                        </>
                      ) : null}
                    </span>
                  </p>
                ) : null}
              </div>
            </div>
          ) : (
            <>
              <div className="min-h-0 flex-1 overflow-y-auto p-4 scrollbar-thin">
                <ChatMessages
                  messages={chat.messages}
                  empty={
                    <EmptyState
                      icon={<MessageSquare />}
                      title={`Ask ${expert.name}`}
                      description={
                        hasScreen
                          ? `Questions include your ${live ? "current screen" : "latest screenshot"}, so you can ask things like “Is this audience too narrow?”`
                          : `Ask about your work, a recommendation, or a strategy. ${canShare ? "Share your screen" : "Upload a screenshot"} to ask about what you’re looking at.`
                      }
                    />
                  }
                />
              </div>
              <div className="shrink-0 border-t border-line p-3">
                <ChatComposer
                  onSend={(text, includeScreen) => void chat.send(text, { includeScreen })}
                  onStop={chat.stop}
                  streaming={chat.streaming}
                  screenAvailable={hasScreen}
                  initialValue={composerSeed.text}
                  autoFocusKey={composerSeed.key}
                  attachments={attachments}
                  placeholder={hasScreen ? "Ask about your screen…" : "Ask a question…"}
                />
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Compact always-visible window */}
      <CompactPortal win={compact.win}>
        <div className="flex h-dvh flex-col bg-surface">
          <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className={cn("size-2 shrink-0 rounded-full", live ? (observer.phase === "analyzing" ? "bg-warn animate-pulse-dot" : "bg-good") : "bg-faint")} />
                <span className="truncate text-[13px] font-semibold">{expert.name}</span>
              </div>
              <p className="truncate text-[11.5px] text-muted">{live ? statusLine : "Not sharing"}</p>
            </div>
            <div className="flex shrink-0 gap-1">
              {live ? (
                <>
                  <Button size="icon-sm" variant="secondary" onClick={observer.analyzeNow} title="Analyze now" aria-label="Analyze now">
                    <ScanEye />
                  </Button>
                  <Button size="icon-sm" variant="danger" onClick={observer.stop} title="Stop sharing" aria-label="Stop sharing">
                    <MonitorOff />
                  </Button>
                </>
              ) : null}
            </div>
          </div>
          {observation ? (
            <p className="border-b border-line bg-canvas px-3 py-2 text-[12px] text-ink-2">
              {observation.activity || observation.summary}
            </p>
          ) : null}
          <div className="min-h-0 flex-1 overflow-y-auto p-3 scrollbar-thin">
            <div className="flex flex-col gap-2.5">
              {analysisError ? <Alert>{analysisError}</Alert> : null}
              <FollowUpQuestions questions={openFollowUps} onAnswer={answerFollowUp} compact />
              {suggestions.slice(0, 3).map((s, i) => (
                <SuggestionCard key={s.id} s={s} defaultOpen={i === 0} compact />
              ))}
              {suggestions.length === 0 ? (
                <p className="px-1 py-6 text-center text-[12.5px] text-muted">
                  {live ? "Recommendations will appear here while you work." : "Share your screen from the main window to start."}
                </p>
              ) : null}
              {chat.messages.length ? (
                <div className="mt-1 border-t border-line pt-3">
                  <ChatMessages messages={chat.messages.slice(-2)} compact />
                </div>
              ) : null}
            </div>
          </div>
          <div className="border-t border-line p-2.5">
            <ChatComposer
              compact
              onSend={(text, includeScreen) => void chat.send(text, { includeScreen })}
              onStop={chat.stop}
              streaming={chat.streaming}
              screenAvailable={hasScreen}
              placeholder="Quick question…"
            />
          </div>
        </div>
      </CompactPortal>
    </div>
  );
}
