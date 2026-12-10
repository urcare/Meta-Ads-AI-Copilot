import { guardApi, jsonError, parseScreenshot, rateLimit } from "@/lib/api";
import { getOwnedSession, insertChatMessage, touchSession } from "@/lib/copilot";
import { canUseExpert, getExpertById } from "@/lib/experts";
import { streamChatAnswer } from "@/lib/ai/chat";
import { describeAiError } from "@/lib/ai/client";

export const maxDuration = 300;

/**
 * Streams an answer as newline-delimited JSON events:
 * {"type":"text","text":"..."} · {"type":"done","sources":[...]} · {"type":"error","message":"..."}
 */
export async function POST(req: Request) {
  const g = await guardApi(req);
  if (g.error) return g.error;
  const body = (await req.json().catch(() => null)) as { sessionId?: unknown; message?: unknown; image?: unknown } | null;
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId : "";
  const question = typeof body?.message === "string" ? body.message.trim() : "";
  if (!question) return jsonError(400, "Type a question first.");
  if (question.length > 8000) return jsonError(400, "That message is too long (8,000 characters max).");

  const session = await getOwnedSession(sessionId, g.user.id);
  if (!session) return jsonError(404, "Session not found.");
  const expert = await getExpertById(session.expert_id);
  if (!expert || !canUseExpert(g.user, expert) || !expert.enabled) return jsonError(403, "This AI expert is not available.");
  if (!rateLimit(`chat:${g.user.id}`, 30, 60_000)) return jsonError(429, "Too many messages. Please wait a moment.");

  const image = body?.image ? parseScreenshot(body.image) : null;
  if (body?.image && !image) return jsonError(400, "Invalid screenshot.");

  await insertChatMessage(session.id, "user", question, Boolean(image));
  await touchSession(session.id);

  const encoder = new TextEncoder();
  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort());

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      let answer = "";
      let sources: string[] = [];
      try {
        const setup = await streamChatAnswer({ user: g.user, expert, session, question, image, signal: abort.signal });
        sources = setup.sources;
        for await (const text of setup.stream) {
          answer += text;
          send({ type: "text", text });
        }
        send({ type: "done", sources });
      } catch (err) {
        if (!abort.signal.aborted) {
          console.error("[chat]", err);
          send({ type: "error", message: describeAiError(err).message });
        }
      } finally {
        if (answer.trim()) await insertChatMessage(session.id, "assistant", answer, false, sources).catch(() => {});
        try {
          controller.close();
        } catch {}
      }
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
