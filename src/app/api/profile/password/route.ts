import { NextResponse } from "next/server";
import { guardApi, jsonError } from "@/lib/api";
import { query, queryOne } from "@/lib/db";
import { createSession, hashPassword, validatePasswordStrength, verifyPassword } from "@/lib/auth";

/** Change the signed-in user's password; signs out all other sessions. */
export async function POST(req: Request) {
  const g = await guardApi(req);
  if (g.error) return g.error;
  const b = (await req.json().catch(() => null)) as { current?: unknown; next?: unknown } | null;
  const current = typeof b?.current === "string" ? b.current : "";
  const next = typeof b?.next === "string" ? b.next : "";
  const row = await queryOne<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = $1", [g.user.id]);
  if (!row || !(await verifyPassword(current, row.password_hash))) return jsonError(400, "Your current password is incorrect.");
  const weak = validatePasswordStrength(next);
  if (weak) return jsonError(400, weak);
  await query("UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1", [g.user.id, await hashPassword(next)]);
  await query("DELETE FROM auth_sessions WHERE user_id = $1", [g.user.id]);
  await createSession(g.user.id);
  return NextResponse.json({ ok: true });
}
