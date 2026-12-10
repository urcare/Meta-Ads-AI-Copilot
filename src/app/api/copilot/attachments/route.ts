import { NextResponse } from "next/server";
import { guardApi, jsonError, rateLimit } from "@/lib/api";
import { getOwnedSession } from "@/lib/copilot";
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_MAX_PER_SESSION, countAttachments, insertAttachment } from "@/lib/attachments";
import { SUPPORTED_EXTENSIONS, UnsupportedFileError, extractText } from "@/lib/rag/extract";

export const maxDuration = 60;

/** Attach a file to one conversation: its text is read by the AI for the rest of that session. */
export async function POST(req: Request) {
  const g = await guardApi(req);
  if (g.error) return g.error;
  if (!rateLimit(`attach:${g.user.id}`, 20, 60_000)) return jsonError(429, "Too many uploads. Please wait a moment.");

  const form = await req.formData().catch(() => null);
  if (!form) return jsonError(400, "Invalid upload.");
  const sessionId = String(form.get("sessionId") ?? "");
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return jsonError(400, "Choose a file to attach.");
  if (file.size > ATTACHMENT_MAX_BYTES) return jsonError(413, `File is larger than ${ATTACHMENT_MAX_BYTES / 1024 / 1024} MB.`);

  const session = await getOwnedSession(sessionId, g.user.id);
  if (!session) return jsonError(404, "Session not found.");
  if ((await countAttachments(session.id)) >= ATTACHMENT_MAX_PER_SESSION) {
    return jsonError(400, `A conversation can have at most ${ATTACHMENT_MAX_PER_SESSION} files. Remove one first.`);
  }

  let text: string;
  try {
    text = await extractText(file.name, Buffer.from(await file.arrayBuffer()));
  } catch (err) {
    if (err instanceof UnsupportedFileError) return jsonError(400, `Unsupported file. Use ${SUPPORTED_EXTENSIONS.join(", ")}.`);
    console.error("[attach]", err);
    return jsonError(400, "Could not read this file.");
  }
  if (!text.trim()) return jsonError(400, "No readable text was found in this file.");

  const attachment = await insertAttachment(session.id, file.name, text);
  return NextResponse.json({ attachment });
}
