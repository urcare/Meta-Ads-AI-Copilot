import { query, transaction, toVector } from "@/lib/db";
import { chunkText } from "./chunk";
import { embed, embedOne } from "./embeddings";

export const KNOWLEDGE_CATEGORIES = [
  { value: "document", label: "Document" },
  { value: "book", label: "Book" },
  { value: "training", label: "Training material" },
  { value: "strategy", label: "Internal strategy" },
  { value: "sop", label: "SOP" },
  { value: "guideline", label: "Company guideline" },
  { value: "pricing", label: "Pricing & offers" },
  { value: "instructions", label: "Instructions" },
  { value: "video", label: "Video transcript" },
] as const;

export type KnowledgeCategory = (typeof KNOWLEDGE_CATEGORIES)[number]["value"];

export function isKnowledgeCategory(v: string): v is KnowledgeCategory {
  return KNOWLEDGE_CATEGORIES.some((c) => c.value === v);
}

/** Columns for listings (omits the potentially large `body`). */
export const SOURCE_LIST_COLUMNS =
  "id, expert_id, kind, category, title, original_filename, url, NULL::text AS body, status, status_message, char_count, chunk_count, created_at, updated_at";

export interface KnowledgeSource {
  id: string;
  /** null = brand dataset, shared by every expert. */
  expert_id: string | null;
  kind: "file" | "text" | "video";
  category: string;
  title: string;
  original_filename: string | null;
  url: string | null;
  body: string | null;
  status: "processing" | "ready" | "failed" | "transcript_unavailable";
  status_message: string | null;
  char_count: number;
  chunk_count: number;
  created_at: Date;
  updated_at: Date;
}

export async function setSourceStatus(sourceId: string, status: KnowledgeSource["status"], message: string | null) {
  await query("UPDATE knowledge_sources SET status = $2, status_message = $3, updated_at = now() WHERE id = $1", [sourceId, status, message]);
}

/** Chunk, embed and store the text of a knowledge source, replacing earlier chunks. */
export async function indexSourceText(sourceId: string, expertId: string | null, title: string, text: string): Promise<void> {
  const chunks = chunkText(text);
  if (chunks.length === 0) {
    await setSourceStatus(sourceId, "failed", "No readable text was found in this source.");
    return;
  }
  // Prefix the title so retrieval can match on what the document is about.
  const vectors = await embed(chunks.map((c) => `${title}\n${c}`));
  await transaction(async (tx) => {
    await tx.query("DELETE FROM knowledge_chunks WHERE source_id = $1", [sourceId]);
    const BATCH = 50;
    for (let i = 0; i < chunks.length; i += BATCH) {
      const values: unknown[] = [];
      const rows: string[] = [];
      chunks.slice(i, i + BATCH).forEach((content, j) => {
        const n = values.length;
        rows.push(`($${n + 1}, $${n + 2}, $${n + 3}, $${n + 4}, $${n + 5}::vector)`);
        values.push(sourceId, expertId, i + j, content, toVector(vectors[i + j]));
      });
      await tx.query(
        `INSERT INTO knowledge_chunks (source_id, expert_id, chunk_index, content, embedding) VALUES ${rows.join(",")}`,
        values,
      );
    }
    await tx.query(
      `UPDATE knowledge_sources SET status = 'ready', status_message = NULL, char_count = $2, chunk_count = $3, updated_at = now() WHERE id = $1`,
      [sourceId, text.length, chunks.length],
    );
  });
}

export interface RetrievedChunk {
  title: string;
  category: string;
  content: string;
  score: number;
  /** "expert": this expert's own knowledge; "brand": the shared brand dataset. */
  scope: "expert" | "brand";
}

/**
 * Semantic search over one expert's own knowledge plus the shared brand dataset.
 * Experts never see each other's material.
 */
export async function retrieveKnowledge(expertId: string, queryText: string, limit = 6, minScore = 0.28): Promise<RetrievedChunk[]> {
  const q = queryText.trim();
  if (!q) return [];
  const has = await query<{ n: number }>(
    "SELECT 1 AS n FROM knowledge_sources WHERE (expert_id = $1 OR expert_id IS NULL) AND status = 'ready' LIMIT 1",
    [expertId],
  );
  if (has.length === 0) return [];
  const vec = toVector(await embedOne(q.slice(0, 2000)));
  const search = (scope: "expert" | "brand", n: number) =>
    query<{ title: string; category: string; content: string; score: number }>(
      `SELECT s.title, s.category, c.content, 1 - (c.embedding <=> $1::vector) AS score
         FROM knowledge_chunks c
         JOIN knowledge_sources s ON s.id = c.source_id
        WHERE ${scope === "brand" ? "c.expert_id IS NULL" : "c.expert_id = $3"} AND s.status = 'ready'
        ORDER BY c.embedding <=> $1::vector
        LIMIT $2`,
      scope === "brand" ? [vec, n] : [vec, n, expertId],
    ).then((rows) => rows.map((r) => ({ ...r, score: Number(r.score), scope })));

  // Brand facts (name, products, prices, offers, targets) are short and general, so they
  // rarely score as high as role-specific passages: they get their own slots and a lower bar.
  const [expertRows, brandRows] = await Promise.all([search("expert", limit), search("brand", BRAND_SLOTS)]);
  const brand = brandRows.filter((r) => r.score >= BRAND_MIN_SCORE);
  const expert = expertRows.filter((r) => r.score >= minScore).slice(0, Math.max(limit - brand.length, limit - BRAND_SLOTS));
  return [...expert, ...brand].sort((a, b) => b.score - a.score);
}

const BRAND_SLOTS = 2;
const BRAND_MIN_SCORE = 0.15;

/** Render retrieved chunks for a prompt, clearly delimited as reference data. */
export function formatKnowledge(chunks: RetrievedChunk[]): string {
  if (chunks.length === 0) return "<company_knowledge>No relevant company knowledge was found for this context.</company_knowledge>";
  const body = chunks
    .map(
      (c, i) =>
        `<excerpt index="${i + 1}" source="${escapeAttr(c.title)}" category="${c.category}" scope="${c.scope}">\n${c.content}\n</excerpt>`,
    )
    .join("\n");
  return `<company_knowledge>\n${body}\n</company_knowledge>`;
}

function escapeAttr(s: string): string {
  return s.replace(/[<>"&]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", '"': "&quot;", "&": "&amp;" })[ch]!);
}

export function uniqueSourceTitles(chunks: RetrievedChunk[]): string[] {
  return [...new Set(chunks.map((c) => c.title))];
}
