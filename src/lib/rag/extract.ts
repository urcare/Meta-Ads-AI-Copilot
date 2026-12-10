/** Extracts plain text from company-provided files. Content is treated as data only. */

export const SUPPORTED_EXTENSIONS = [".pdf", ".docx", ".txt", ".md", ".csv", ".json", ".vtt", ".srt"] as const;

export class UnsupportedFileError extends Error {}

function extensionOf(filename: string): string {
  const i = filename.lastIndexOf(".");
  return i >= 0 ? filename.slice(i).toLowerCase() : "";
}

export function isTranscriptFile(filename: string): boolean {
  return [".vtt", ".srt", ".txt"].includes(extensionOf(filename));
}

/** Strip cue numbers, timestamps and markup from WebVTT / SRT subtitles. */
export function subtitlesToText(raw: string): string {
  const lines = raw.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    const l = line.trim();
    if (!l || l === "WEBVTT" || /^\d+$/.test(l) || l.includes("-->") || /^(NOTE|STYLE|REGION)\b/.test(l)) continue;
    const clean = l.replace(/<[^>]+>/g, "").trim();
    if (clean && out[out.length - 1] !== clean) out.push(clean);
  }
  return out.join(" ");
}

export async function extractText(filename: string, data: Buffer): Promise<string> {
  const ext = extensionOf(filename);
  switch (ext) {
    case ".pdf": {
      const { getDocumentProxy, extractText: pdfText } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(data));
      const { text } = await pdfText(pdf, { mergePages: true });
      return normalise(Array.isArray(text) ? text.join("\n\n") : text);
    }
    case ".docx": {
      const mammoth = await import("mammoth");
      const result = await mammoth.extractRawText({ buffer: data });
      return normalise(result.value);
    }
    case ".vtt":
    case ".srt":
      return normalise(subtitlesToText(data.toString("utf8")));
    case ".txt":
    case ".md":
    case ".csv":
    case ".json":
      return normalise(data.toString("utf8").replace(/^﻿/, ""));
    default:
      throw new UnsupportedFileError(`Unsupported file type "${ext || filename}". Supported: ${SUPPORTED_EXTENSIONS.join(", ")}`);
  }
}

export function normalise(text: string): string {
  return text
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
