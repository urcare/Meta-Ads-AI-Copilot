import { NextResponse } from "next/server";
import { guardApi, jsonError } from "@/lib/api";
import { canUseExpert, getExpertBySlug } from "@/lib/experts";
import { createCopilotSession } from "@/lib/copilot";

/** Start a copilot session (screen assistance or mentor chat) with one expert. */
export async function POST(req: Request) {
  const g = await guardApi(req);
  if (g.error) return g.error;
  const body = (await req.json().catch(() => null)) as { expertSlug?: unknown; mode?: unknown; goal?: unknown } | null;
  const slug = typeof body?.expertSlug === "string" ? body.expertSlug : "";
  const mode = body?.mode === "mentor" ? "mentor" : "screen";
  const goal = typeof body?.goal === "string" ? body.goal.trim() : "";

  const expert = await getExpertBySlug(slug);
  if (!expert || !canUseExpert(g.user, expert)) return jsonError(404, "This AI expert is not available to you.");
  if (!expert.enabled) return jsonError(409, "This AI expert is currently disabled by an administrator.");

  const session = await createCopilotSession(g.user.id, expert.id, mode, goal);
  return NextResponse.json({ session: { id: session.id, mode: session.mode, goal: session.goal, startedAt: session.started_at } });
}
