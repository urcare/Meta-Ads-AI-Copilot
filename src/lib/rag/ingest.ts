import { extractText, isTranscriptFile, UnsupportedFileError, normalise } from "./extract";
import { fetchYouTubeTranscript, parseYouTubeId } from "./youtube";
import { indexSourceText, setSourceStatus } from "./knowledge";

export type IngestPayload =
  | { kind: "file"; filename: string; data: Buffer }
  | { kind: "text"; text: string }
  | { kind: "video"; url: string; transcript?: { filename: string; data: Buffer } };

/** Extract, chunk and embed a source. Updates its status; never throws. */
export async function processSource(sourceId: string, expertId: string | null, title: string, payload: IngestPayload): Promise<void> {
  try {
    let text = "";
    if (payload.kind === "file") {
      text = await extractText(payload.filename, payload.data);
    } else if (payload.kind === "text") {
      text = normalise(payload.text);
    } else {
      if (payload.transcript) {
        if (!isTranscriptFile(payload.transcript.filename)) {
          await setSourceStatus(sourceId, "failed", "Transcript must be a .vtt, .srt or .txt file.");
          return;
        }
        text = await extractText(payload.transcript.filename, payload.transcript.data);
      } else {
        const id = parseYouTubeId(payload.url);
        if (!id) {
          await setSourceStatus(
            sourceId,
            "transcript_unavailable",
            "Transcripts can only be fetched automatically from YouTube. Upload a transcript file for this video.",
          );
          return;
        }
        const result = await fetchYouTubeTranscript(id);
        if (!result.ok || !result.text) {
          await setSourceStatus(sourceId, "transcript_unavailable", result.reason ?? "Transcript not accessible.");
          return;
        }
        text = result.text;
      }
    }
    if (text.trim().length < 20) {
      await setSourceStatus(sourceId, "failed", "No readable text was found. Scanned PDFs without a text layer are not supported.");
      return;
    }
    await indexSourceText(sourceId, expertId, title, text);
  } catch (err) {
    console.error("[knowledge] processing failed", err);
    const message =
      err instanceof UnsupportedFileError
        ? err.message
        : `Processing failed: ${err instanceof Error ? err.message.slice(0, 300) : "unknown error"}`;
    await setSourceStatus(sourceId, "failed", message).catch(() => {});
  }
}
