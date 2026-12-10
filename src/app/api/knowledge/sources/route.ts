import { NextResponse, after } from "next/server";
import { guardApi, jsonError } from "@/lib/api";
import { query, queryOne } from "@/lib/db";
import { canUseExpert, getExpertById } from "@/lib/experts";
import { SOURCE_LIST_COLUMNS, isKnowledgeCategory, type KnowledgeSource } from "@/lib/rag/knowledge";
import { processSource, type IngestPayload } from "@/lib/rag/ingest";
import { SUPPORTED_EXTENSIONS } from "@/lib/rag/extract";

export const maxDuration = 300;

/** expertId value that addresses the shared brand dataset. */
const BRAND = "brand";

function maxUploadBytes(): number {
  const mb = Number(process.env.KNOWLEDGE_MAX_UPLOAD_MB ?? 40);
  return (Number.isFinite(mb) && mb > 0 ? mb : 40) * 1024 * 1024;
}

/**
 * List sources of one expert (employees may view their own experts' sources),
 * or of the shared brand dataset with expertId=brand (used by every expert).
 */
export async function GET(req: Request) {
  const g = await guardApi(req);
  if (g.error) return g.error;
  const expertId = new URL(req.url).searchParams.get("expertId") ?? "";
  if (expertId === BRAND) {
    const sources = await query<KnowledgeSource>(
      `SELECT ${SOURCE_LIST_COLUMNS} FROM knowledge_sources WHERE expert_id IS NULL ORDER BY created_at DESC`,
    );
    return NextResponse.json({ sources });
  }
  const expert = /^[0-9a-f-]{36}$/i.test(expertId) ? await getExpertById(expertId) : null;
  if (!expert || !canUseExpert(g.user, expert)) return jsonError(404, "Expert not found.");
  const sources = await query<KnowledgeSource>(
    `SELECT ${SOURCE_LIST_COLUMNS} FROM knowledge_sources WHERE expert_id = $1 ORDER BY created_at DESC`,
    [expert.id],
  );
  return NextResponse.json({ sources });
}

/** Add a knowledge source (administrators only). Processing continues after the response. */
export async function POST(req: Request) {
  const g = await guardApi(req, { admin: true });
  if (g.error) return g.error;

  const form = await req.formData().catch(() => null);
  if (!form) return jsonError(400, "Invalid form data.");
  const expertId = String(form.get("expertId") ?? "");
  const kind = String(form.get("kind") ?? "");
  const category = String(form.get("category") ?? "document");
  let title = String(form.get("title") ?? "").trim().slice(0, 200);

  const brand = expertId === BRAND;
  const expert = !brand && /^[0-9a-f-]{36}$/i.test(expertId) ? await getExpertById(expertId) : null;
  if (!brand && !expert) return jsonError(404, "Expert not found.");
  const ownerId = expert?.id ?? null; // null = brand dataset
  if (!isKnowledgeCategory(category)) return jsonError(400, "Unknown category.");

  let payload: IngestPayload;
  let originalFilename: string | null = null;
  let url: string | null = null;

  if (kind === "file") {
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return jsonError(400, "Choose a file to upload.");
    if (file.size > maxUploadBytes()) return jsonError(413, `File is larger than ${maxUploadBytes() / 1024 / 1024} MB.`);
    const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    if (!(SUPPORTED_EXTENSIONS as readonly string[]).includes(ext)) {
      return jsonError(400, `Unsupported file type. Supported: ${SUPPORTED_EXTENSIONS.join(", ")}`);
    }
    originalFilename = file.name.slice(0, 255);
    title ||= file.name.replace(/\.[^.]+$/, "");
    payload = { kind: "file", filename: file.name, data: Buffer.from(await file.arrayBuffer()) };
  } else if (kind === "text") {
    const text = String(form.get("text") ?? "");
    if (text.trim().length < 20) return jsonError(400, "Enter at least a few sentences of knowledge.");
    if (text.length > 500_000) return jsonError(413, "Text is too long (500,000 characters max). Upload it as a file instead.");
    if (!title) return jsonError(400, "Give this knowledge a title.");
    payload = { kind: "text", text };
  } else if (kind === "video") {
    url = String(form.get("url") ?? "").trim();
    try {
      const u = new URL(url);
      if (!["http:", "https:"].includes(u.protocol)) throw new Error();
    } catch {
      return jsonError(400, "Enter a valid video URL.");
    }
    if (!title) return jsonError(400, "Give this video a title.");
    const transcript = form.get("transcript");
    payload = {
      kind: "video",
      url,
      transcript:
        transcript instanceof File && transcript.size > 0
          ? { filename: transcript.name, data: Buffer.from(await transcript.arrayBuffer()) }
          : undefined,
    };
  } else {
    return jsonError(400, "Unknown source type.");
  }

  const source = (await queryOne<KnowledgeSource>(
    `INSERT INTO knowledge_sources (expert_id, kind, category, title, original_filename, url, body, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [ownerId, kind, category, title, originalFilename, url, payload.kind === "text" ? payload.text : null, g.user.id],
  ))!;

  after(() => processSource(source.id, ownerId, title, payload));
  return NextResponse.json({ source }, { status: 201 });
}
