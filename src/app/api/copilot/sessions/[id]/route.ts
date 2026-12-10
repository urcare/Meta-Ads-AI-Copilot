import { NextResponse } from "next/server";
import { guardApi, jsonError } from "@/lib/api";
import { getOwnedSession, updateSession } from "@/lib/copilot";

/** Update the employee's goal or end the session (e.g. when screen sharing stops). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guardApi(req);
  if (g.error) return g.error;
  const { id } = await ctx.params;
  const session = await getOwnedSession(id, g.user.id);
  if (!session) return jsonError(404, "Session not found.");
  const body = (await req.json().catch(() => null)) as { goal?: unknown; end?: unknown } | null;
  await updateSession(id, {
    goal: typeof body?.goal === "string" ? body.goal.trim() : undefined,
    end: body?.end === true,
  });
  return NextResponse.json({ ok: true });
}
