import { NextResponse } from "next/server";
import { guardApi, jsonError, rateLimit } from "@/lib/api";
import { getOwnedSession } from "@/lib/copilot";
import { getExpertById } from "@/lib/experts";
import { listAttachments } from "@/lib/attachments";
import { generateContextDocument } from "@/lib/ai/context";
import { describeAiError } from "@/lib/ai/client";

export const maxDuration = 120;

/** Builds a Markdown context document from this session's chat, files and screen memory. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guardApi(req);
  if (g.error) return g.error;
  const { id } = await ctx.params;
  const session = await getOwnedSession(id, g.user.id);
  if (!session) return jsonError(404, "Session not found.");
  const expert = await getExpertById(session.expert_id);
  if (!expert) return jsonError(404, "Expert not found.");
  if (!rateLimit(`context:${g.user.id}`, 6, 60_000)) return jsonError(429, "Please wait a moment before generating again.");

  try {
    const result = await generateContextDocument({ user: g.user, expert, session, attachments: await listAttachments(session.id) });
    if ("empty" in result) return jsonError(400, "Nothing to summarise yet. Chat or attach a file first.");
    return NextResponse.json({ markdown: result.markdown });
  } catch (err) {
    console.error("[context]", err);
    const e = describeAiError(err);
    return jsonError(e.status, e.message);
  }
}
