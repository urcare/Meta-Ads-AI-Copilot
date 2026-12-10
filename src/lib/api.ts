import { NextResponse } from "next/server";
import { getCurrentUser, type SessionUser } from "@/lib/auth";

export function jsonError(status: number, message: string) {
  return NextResponse.json({ error: message }, { status });
}

/** Reject cross-origin state-changing requests (defence in depth on top of SameSite cookies). */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // same-origin fetches from older browsers / server tools
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

type Guarded = { user: SessionUser; error?: never } | { user?: never; error: NextResponse };

export async function guardApi(req: Request, opts: { admin?: boolean } = {}): Promise<Guarded> {
  if (req.method !== "GET" && !isSameOrigin(req)) return { error: jsonError(403, "Cross-origin request rejected.") };
  const user = await getCurrentUser();
  if (!user) return { error: jsonError(401, "Please sign in again.") };
  if (opts.admin && user.role !== "admin") return { error: jsonError(403, "Administrator access required.") };
  return { user };
}

export type ImageMediaType = "image/jpeg" | "image/png" | "image/webp";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Validate a base64 screenshot sent by the browser. Accepts a data URL or bare base64. */
export function parseScreenshot(input: unknown): { data: string; mediaType: ImageMediaType } | null {
  if (typeof input !== "string" || input.length < 100) return null;
  let data = input;
  let mediaType: ImageMediaType = "image/jpeg";
  const m = input.match(/^data:(image\/(?:jpeg|png|webp));base64,/);
  if (m) {
    mediaType = m[1] as ImageMediaType;
    data = input.slice(m[0].length);
  }
  if (data.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
  const head = Buffer.from(data.slice(0, 24), "base64");
  const isJpeg = head[0] === 0xff && head[1] === 0xd8;
  const isPng = head[0] === 0x89 && head[1] === 0x50;
  const isWebp = head.subarray(8, 12).toString("ascii") === "WEBP";
  if (isJpeg) mediaType = "image/jpeg";
  else if (isPng) mediaType = "image/png";
  else if (isWebp) mediaType = "image/webp";
  else return null;
  return { data, mediaType };
}

// ── Simple per-key sliding-window rate limiter (single instance, in memory) ──
const buckets = new Map<string, number[]>();

export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= max) {
    buckets.set(key, hits);
    return false;
  }
  hits.push(now);
  buckets.set(key, hits);
  return true;
}
