import { NextResponse } from "next/server";
import { guardApi, jsonError, parseScreenshot, rateLimit } from "@/lib/api";
import { getOwnedSession } from "@/lib/copilot";
import { canUseExpert, getExpertById } from "@/lib/experts";
import { analyzeScreen } from "@/lib/ai/analyze";
import { describeAiError } from "@/lib/ai/client";

export const maxDuration = 120;

// One analysis at a time per session; the browser queues the newest frame meanwhile.
const inFlight = new Set<string>();

export async function POST(req: Request) {
  const g = await guardApi(req);
  if (g.error) return g.error;
  const body = (await req.json().catch(() => null)) as { sessionId?: unknown; image?: unknown; trigger?: unknown } | null;
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId : "";
  const trigger = body?.trigger === "manual" ? "manual" : body?.trigger === "initial" ? "initial" : "change";

  const session = await getOwnedSession(sessionId, g.user.id);
  if (!session || session.mode !== "screen") return jsonError(404, "Session not found.");
  if (session.ended_at) return jsonError(409, "This screen-sharing session has ended.");
  const expert = await getExpertById(session.expert_id);
  if (!expert || !canUseExpert(g.user, expert) || !expert.enabled) return jsonError(403, "This AI expert is not available.");

  const image = parseScreenshot(body?.image);
  if (!image) return jsonError(400, "Invalid screenshot.");

  if (!rateLimit(`analyze:${g.user.id}`, 20, 60_000)) return jsonError(429, "Analysis rate limit reached. Pausing briefly.");
  if (inFlight.has(session.id)) return jsonError(409, "An analysis is already running for this session.");

  inFlight.add(session.id);
  try {
    const result = await analyzeScreen({
      user: g.user,
      expert,
      session,
      imageBase64: image.data,
      mediaType: image.mediaType,
      trigger,
    });
    return NextResponse.json(result);
  } catch (err) {
    console.error("[analyze]", err);
    const { status, message } = describeAiError(err);
    return jsonError(status, message);
  } finally {
    inFlight.delete(session.id);
  }
}
