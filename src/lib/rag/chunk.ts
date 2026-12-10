/**
 * Split text into overlapping chunks along paragraph and sentence boundaries.
 * ~1,200 characters keeps each chunk focused while leaving room for context.
 */
export function chunkText(text: string, target = 1200, overlap = 200): string[] {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const pieces: string[] = [];
  for (const p of paragraphs) {
    if (p.length <= target) {
      pieces.push(p);
      continue;
    }
    // Break long paragraphs into sentences, then hard-wrap anything still too long.
    const sentences = p.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [p];
    for (const s of sentences) {
      let rest = s.trim();
      while (rest.length > target) {
        pieces.push(rest.slice(0, target));
        rest = rest.slice(target - overlap);
      }
      if (rest) pieces.push(rest);
    }
  }

  const chunks: string[] = [];
  let current = "";
  for (const piece of pieces) {
    if (current && current.length + piece.length + 2 > target) {
      chunks.push(current);
      // Carry the tail of the previous chunk forward for continuity.
      const tail = current.slice(-overlap);
      const cut = tail.indexOf(" ");
      current = (cut >= 0 ? tail.slice(cut + 1) : tail) + "\n\n" + piece;
    } else {
      current = current ? `${current}\n\n${piece}` : piece;
    }
  }
  if (current.trim()) chunks.push(current);
  return chunks.filter((c) => c.trim().length >= 20);
}
