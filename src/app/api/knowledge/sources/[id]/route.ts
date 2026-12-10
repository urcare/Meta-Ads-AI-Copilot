import { NextResponse, after } from "next/server";
import { guardApi, jsonError } from "@/lib/api";
import { query, queryOne } from "@/lib/db";
import { isKnowledgeCategory, type KnowledgeSource } from "@/lib/rag/knowledge";
import { processSource } from "@/lib/rag/ingest";

export const maxDuration = 300;

async function loadSource(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return queryOne<KnowledgeSource>("SELECT * FROM knowledge_sources WHERE id = $1", [id]);
}

/** Full source including manual text, for the edit form. Administrators only. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guardApi(req, { admin: true });
  if (g.error) return g.error;
  const { id } = await ctx.params;
  const source = await loadSource(id);
  if (!source) return jsonError(404, "Source not found.");
  return NextResponse.json({ source });
}

/**
 * Update a source: rename / recategorise, or (for videos) attach a transcript
 * file or retry fetching captions. Administrators only.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guardApi(req, { admin: true });
  if (g.error) return g.error;
  const { id } = await ctx.params;
  const source = await loadSource(id);
  if (!source) return jsonError(404, "Source not found.");

  const form = await req.formData().catch(() => null);
  if (!form) return jsonError(400, "Invalid form data.");
  const title = String(form.get("title") ?? source.title).trim().slice(0, 200) || source.title;
  const category = String(form.get("category") ?? source.category);
  if (!isKnowledgeCategory(category)) return jsonError(400, "Unknown category.");

  await query("UPDATE knowledge_sources SET title = $2, category = $3, updated_at = now() WHERE id = $1", [id, title, category]);

  const text = form.get("text");
  if (source.kind === "text" && typeof text === "string" && text.trim()) {
    if (text.trim().length < 20) return jsonError(400, "Enter at least a few sentences of knowledge.");
    if (text.length > 500_000) return jsonError(413, "Text is too long (500,000 characters max).");
    await query("UPDATE knowledge_sources SET status = 'processing', status_message = NULL, body = $2 WHERE id = $1", [id, text]);
    after(() => processSource(id, source.expert_id, title, { kind: "text", text }));
  }

  const transcript = form.get("transcript");
  const retry = form.get("retry") === "true";
  if (source.kind === "video" && ((transcript instanceof File && transcript.size > 0) || retry)) {
    const payload = {
      kind: "video" as const,
      url: source.url ?? "",
      transcript:
        transcript instanceof File && transcript.size > 0
          ? { filename: transcript.name, data: Buffer.from(await transcript.arrayBuffer()) }
          : undefined,
    };
    await query("UPDATE knowledge_sources SET status = 'processing', status_message = NULL WHERE id = $1", [id]);
    after(() => processSource(id, source.expert_id, title, payload));
  }
  const updated = await loadSource(id);
  return NextResponse.json({ source: updated ? { ...updated, body: null } : null });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guardApi(req, { admin: true });
  if (g.error) return g.error;
  const { id } = await ctx.params;
  const source = await loadSource(id);
  if (!source) return jsonError(404, "Source not found.");
  await query("DELETE FROM knowledge_sources WHERE id = $1", [id]);
  return NextResponse.json({ ok: true });
}
