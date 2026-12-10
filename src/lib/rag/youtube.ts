/**
 * Fetches a YouTube video's publicly available caption track, if one exists.
 * Many videos have no accessible captions; callers must then ask for a
 * transcript file and mark the source as "transcript unavailable".
 */
import { normalise } from "./extract";

export function parseYouTubeId(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\.|^m\./, "");
  if (host === "youtu.be") return url.pathname.slice(1).split("/")[0] || null;
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") return url.searchParams.get("v");
    const m = url.pathname.match(/^\/(embed|shorts|live|v)\/([\w-]{6,})/);
    if (m) return m[2];
  }
  return null;
}

export interface TranscriptResult {
  ok: boolean;
  text?: string;
  title?: string;
  reason?: string;
}

export async function fetchYouTubeTranscript(videoId: string): Promise<TranscriptResult> {
  if (!/^[\w-]{6,20}$/.test(videoId)) return { ok: false, reason: "Invalid YouTube video ID." };
  try {
    const page = await fetch(`https://www.youtube.com/watch?v=${videoId}&hl=en`, {
      headers: { "Accept-Language": "en-US,en;q=0.9", "User-Agent": "Mozilla/5.0 (compatible; EmployeeCopilot/1.0)" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!page.ok) return { ok: false, reason: `YouTube returned HTTP ${page.status}.` };
    const html = await page.text();
    const title = html.match(/<meta name="title" content="([^"]*)"/)?.[1];
    const tracksMatch = html.match(/"captionTracks":(\[.*?\])/);
    if (!tracksMatch) {
      return { ok: false, title, reason: "This video has no publicly accessible captions. Upload a transcript file instead." };
    }
    const tracks = JSON.parse(tracksMatch[1]) as Array<{ baseUrl: string; languageCode: string; kind?: string }>;
    const track =
      tracks.find((t) => t.languageCode?.startsWith("en") && t.kind !== "asr") ??
      tracks.find((t) => t.languageCode?.startsWith("en")) ??
      tracks[0];
    const trackUrl = new URL(track.baseUrl.replace(/\\u0026/g, "&"));
    if (!trackUrl.hostname.endsWith("youtube.com")) return { ok: false, title, reason: "Unexpected caption host." };
    trackUrl.searchParams.set("fmt", "json3");
    const capRes = await fetch(trackUrl, { signal: AbortSignal.timeout(15_000) });
    const body = capRes.ok ? await capRes.text() : "";
    if (!body) {
      return { ok: false, title, reason: "YouTube did not return the caption track (it may require sign-in). Upload a transcript file instead." };
    }
    const json = JSON.parse(body) as { events?: Array<{ segs?: Array<{ utf8?: string }> }> };
    const text = normalise(
      (json.events ?? [])
        .map((e) => (e.segs ?? []).map((s) => s.utf8 ?? "").join(""))
        .join(" ")
        .replace(/\s+/g, " "),
    );
    if (text.length < 50) return { ok: false, title, reason: "The caption track was empty. Upload a transcript file instead." };
    return { ok: true, text, title };
  } catch (err) {
    return { ok: false, reason: `Could not retrieve captions: ${err instanceof Error ? err.message : "unknown error"}. Upload a transcript file instead.` };
  }
}
