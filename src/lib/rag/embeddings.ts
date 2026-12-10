/**
 * Local sentence embeddings (no external API key needed). The model is
 * downloaded once from Hugging Face on first use and cached in ./.models-cache.
 * The model must output 384-dimensional vectors (see EMBEDDING_DIMENSIONS).
 */
import path from "node:path";
import { EMBEDDING_DIMENSIONS } from "@/lib/db/schema";

type Extractor = (texts: string[], opts: { pooling: "mean"; normalize: boolean }) => Promise<{ tolist(): number[][] }>;

const globalForEmb = globalThis as unknown as { __copilotExtractor?: Promise<Extractor> };

async function loadExtractor(): Promise<Extractor> {
  const { pipeline, env } = await import("@huggingface/transformers");
  // Serverless hosts (Vercel) only allow writes to /tmp.
  env.cacheDir = process.env.VERCEL ? "/tmp/models-cache" : path.join(process.cwd(), ".models-cache");
  env.allowLocalModels = false;
  const model = process.env.EMBEDDING_MODEL || "Xenova/all-MiniLM-L6-v2";
  const extractor = await pipeline("feature-extraction", model, { dtype: "q8" });
  return extractor as unknown as Extractor;
}

function getExtractor(): Promise<Extractor> {
  if (!globalForEmb.__copilotExtractor) {
    globalForEmb.__copilotExtractor = loadExtractor().catch((err) => {
      globalForEmb.__copilotExtractor = undefined;
      throw err;
    });
  }
  return globalForEmb.__copilotExtractor;
}

export async function embed(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const extractor = await getExtractor();
  const out: number[][] = [];
  const BATCH = 16;
  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH).map((t) => t.slice(0, 2000));
    const result = await extractor(batch, { pooling: "mean", normalize: true });
    out.push(...result.tolist());
  }
  if (out[0] && out[0].length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `EMBEDDING_MODEL produces ${out[0].length}-dimensional vectors; this installation expects ${EMBEDDING_DIMENSIONS}.`,
    );
  }
  return out;
}

export async function embedOne(text: string): Promise<number[]> {
  const [v] = await embed([text]);
  return v;
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
