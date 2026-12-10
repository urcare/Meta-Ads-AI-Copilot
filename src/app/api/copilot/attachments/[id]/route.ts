import { NextResponse } from "next/server";
import { guardApi, jsonError } from "@/lib/api";
import { deleteOwnedAttachment } from "@/lib/attachments";

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guardApi(req);
  if (g.error) return g.error;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError(404, "File not found.");
  if (!(await deleteOwnedAttachment(id, g.user.id))) return jsonError(404, "File not found.");
  return NextResponse.json({ ok: true });
}
