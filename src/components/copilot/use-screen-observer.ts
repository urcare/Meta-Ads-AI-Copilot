"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  SAMPLE_H,
  SAMPLE_W,
  SENSITIVITY,
  type Sensitivity,
  type Signature,
  compareFrames,
  isMeaningful,
  isStable,
  lumaSignature,
} from "./frame-diff";

export type ShareStatus = "idle" | "requesting" | "live";
export type ObserverPhase = "watching" | "settling" | "cooldown" | "analyzing" | "paused";
export type AnalyzeTrigger = "initial" | "change" | "manual";
/** Return "backoff" to pause automatic analysis for a while (rate limits, configuration errors). */
export type AnalyzeHandler = (frame: string, trigger: AnalyzeTrigger) => Promise<void | "backoff">;

const TICK_MS = 1000;
const BACKOFF_MS = 30_000;
const MAX_EDGE = 1568; // larger images are downscaled by the model anyway

interface CaptureSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  close?: () => void;
}

interface ImageCaptureLike {
  grabFrame(): Promise<ImageBitmap>;
}

/** Timer running in a worker so sampling is not throttled while the tab is in the background. */
function createTicker(onTick: () => void): () => void {
  const code = "let t;onmessage=e=>{clearInterval(t);if(e.data>0)t=setInterval(()=>postMessage(0),e.data)}";
  try {
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    const worker = new Worker(url);
    worker.onmessage = onTick;
    worker.postMessage(TICK_MS);
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    const id = setInterval(onTick, TICK_MS);
    return () => clearInterval(id);
  }
}

export function useScreenObserver({ sensitivity, onAnalyze, onEnded }: {
  sensitivity: Sensitivity;
  onAnalyze: AnalyzeHandler;
  onEnded?: () => void;
}) {
  const [status, setStatus] = useState<ShareStatus>("idle");
  const [phase, setPhase] = useState<ObserverPhase>("watching");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [surface, setSurface] = useState<string | null>(null);

  const r = useRef({
    stream: null as MediaStream | null,
    video: null as HTMLVideoElement | null,
    capture: null as ImageCaptureLike | null,
    sampleCanvas: null as HTMLCanvasElement | null,
    stopTicker: null as null | (() => void),
    prevSig: null as Signature | null,
    analyzedSig: null as Signature | null,
    stableTicks: 0,
    inFlight: false,
    sampling: false,
    lastAnalysisEnd: 0,
    pausedUntil: 0,
    generation: 0,
  });

  // Keep the latest callbacks / settings without restarting the loop.
  const latest = useRef({ sensitivity, onAnalyze, onEnded });
  latest.current = { sensitivity, onAnalyze, onEnded };

  const grab = useCallback(async (): Promise<CaptureSource | null> => {
    const s = r.current;
    if (s.capture) {
      try {
        const bmp = await s.capture.grabFrame();
        return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
      } catch {
        // Track muted (e.g. captured window minimised) — fall back to the video element.
      }
    }
    const v = s.video;
    if (v && v.readyState >= 2 && v.videoWidth > 0) return { source: v, width: v.videoWidth, height: v.videoHeight };
    return null;
  }, []);

  /** Full-resolution JPEG of the current screen as a data URL, or null if unavailable. */
  const captureFrame = useCallback(async (): Promise<string | null> => {
    const frame = await grab();
    if (!frame) return null;
    const scale = Math.min(1, MAX_EDGE / Math.max(frame.width, frame.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(frame.width * scale);
    canvas.height = Math.round(frame.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(frame.source, 0, 0, canvas.width, canvas.height);
    frame.close?.();
    return canvas.toDataURL("image/jpeg", 0.85);
  }, [grab]);

  const runAnalysis = useCallback(
    async (trigger: AnalyzeTrigger, sig: Signature | null) => {
      const s = r.current;
      if (s.inFlight || !s.stream) return;
      const gen = s.generation;
      s.inFlight = true;
      if (sig) s.analyzedSig = sig;
      setPhase("analyzing");
      try {
        const frame = await captureFrame();
        if (!frame || gen !== s.generation) return;
        const result = await latest.current.onAnalyze(frame, trigger);
        if (result === "backoff") s.pausedUntil = Date.now() + BACKOFF_MS;
      } finally {
        if (gen === s.generation) {
          s.inFlight = false;
          s.lastAnalysisEnd = Date.now();
          setPhase(s.pausedUntil > Date.now() ? "paused" : "watching");
        }
      }
    },
    [captureFrame],
  );

  const sample = useCallback(async () => {
    const s = r.current;
    if (!s.stream || s.sampling) return;
    s.sampling = true;
    try {
      const frame = await grab();
      if (!frame) return;
      const canvas = (s.sampleCanvas ??= Object.assign(document.createElement("canvas"), { width: SAMPLE_W, height: SAMPLE_H }));
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      // Averaging downscale keeps small interface text (e.g. a budget value) visible in the sample.
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(frame.source, 0, 0, SAMPLE_W, SAMPLE_H);
      frame.close?.();
      const sig = lumaSignature(ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data);

      const prev = s.prevSig;
      s.prevSig = sig;
      s.stableTicks = prev && isStable(compareFrames(prev, sig)) ? s.stableTicks + 1 : 0;
      if (s.inFlight) return;

      const cfg = SENSITIVITY[latest.current.sensitivity];
      const now = Date.now();
      if (s.pausedUntil > now) {
        setPhase("paused");
        return;
      }
      if (!s.analyzedSig) {
        // First frame of the session: analyse once the screen is steady.
        if (s.stableTicks >= 2) void runAnalysis("initial", sig);
        return;
      }
      const meaningful = isMeaningful(compareFrames(s.analyzedSig, sig), cfg);
      if (!meaningful) {
        setPhase("watching");
      } else if (s.stableTicks < cfg.settle) {
        setPhase("settling");
      } else if (now - s.lastAnalysisEnd < cfg.cooldownMs) {
        setPhase("cooldown");
      } else {
        void runAnalysis("change", sig);
      }
    } finally {
      s.sampling = false;
    }
  }, [grab, runAnalysis]);

  const teardown = useCallback(() => {
    const s = r.current;
    s.generation++;
    s.stopTicker?.();
    s.stopTicker = null;
    s.stream?.getTracks().forEach((t) => t.stop());
    s.stream = null;
    if (s.video) {
      s.video.srcObject = null;
      s.video = null;
    }
    s.capture = null;
    s.prevSig = null;
    s.analyzedSig = null;
    s.stableTicks = 0;
    s.inFlight = false;
    s.pausedUntil = 0;
    setStream(null);
    setSurface(null);
    setStatus("idle");
    setPhase("watching");
  }, []);

  const stop = useCallback(() => {
    if (!r.current.stream) return;
    teardown();
    latest.current.onEnded?.();
  }, [teardown]);

  const start = useCallback(async () => {
    if (r.current.stream) return;
    setError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError("This browser does not support screen sharing. Use a current version of Chrome, Edge or Firefox.");
      return;
    }
    setStatus("requesting");
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getDisplayMedia({
        // cursor: "never" keeps mouse movement from looking like a screen change (ignored where unsupported).
        video: { frameRate: { ideal: 5, max: 10 }, width: { ideal: 1920 }, height: { ideal: 1080 }, cursor: "never" } as MediaTrackConstraints,
        audio: false,
        // Chromium hints: don't offer this tab itself, allow switching the shared tab later.
        selfBrowserSurface: "exclude",
        surfaceSwitching: "include",
        monitorTypeSurfaces: "include",
      } as DisplayMediaStreamOptions);
    } catch (err) {
      setStatus("idle");
      const name = err instanceof DOMException ? err.name : "";
      setError(name === "NotAllowedError" ? null : "Screen sharing could not be started. Please try again.");
      return;
    }
    const track = media.getVideoTracks()[0];
    if (!track) {
      media.getTracks().forEach((t) => t.stop());
      setStatus("idle");
      return;
    }
    track.addEventListener("ended", () => stop());
    try {
      track.contentHint = "detail";
    } catch {}
    setSurface((track.getSettings() as MediaTrackSettings & { displaySurface?: string }).displaySurface ?? null);

    const s = r.current;
    s.stream = media;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = media;
    void video.play().catch(() => {});
    s.video = video;
    const IC = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => ImageCaptureLike }).ImageCapture;
    s.capture = IC ? new IC(track) : null;
    s.lastAnalysisEnd = 0;
    s.generation++;
    s.stopTicker = createTicker(() => void sample());

    setStream(media);
    setStatus("live");
    setPhase("watching");
  }, [sample, stop]);

  const analyzeNow = useCallback(() => {
    r.current.pausedUntil = 0;
    void runAnalysis("manual", r.current.prevSig);
  }, [runAnalysis]);

  // Stop capturing if the component unmounts (e.g. navigating away).
  useEffect(() => () => teardown(), [teardown]);

  return { status, phase, stream, error, surface, start, stop, analyzeNow, captureFrame };
}
