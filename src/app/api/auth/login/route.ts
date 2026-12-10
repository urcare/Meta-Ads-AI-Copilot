import { NextResponse } from "next/server";
import { queryOne } from "@/lib/db";
import { clearLoginFailures, createSession, hashPassword, isLoginThrottled, recordLoginFailure, verifyPassword } from "@/lib/auth";
import { isSameOrigin, jsonError } from "@/lib/api";

// Used to keep response timing similar whether or not the email exists.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hashPassword(crypto.randomUUID()));

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return jsonError(403, "Cross-origin request rejected.");
  const body = (await req.json().catch(() => null)) as { email?: unknown; password?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!email || !password || password.length > 200) return jsonError(400, "Enter your email and password.");

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const key = `${email}|${ip}`;
  if (isLoginThrottled(key)) return jsonError(429, "Too many attempts. Try again in 15 minutes.");

  const user = await queryOne<{ id: string; password_hash: string; is_active: boolean }>(
    "SELECT id, password_hash, is_active FROM users WHERE email = $1",
    [email],
  );
  const ok = await verifyPassword(password, user?.password_hash ?? (await getDummyHash()));
  if (!user || !ok || !user.is_active) {
    recordLoginFailure(key);
    return jsonError(401, user && ok && !user.is_active ? "This account has been deactivated." : "Incorrect email or password.");
  }
  clearLoginFailures(key);
  await createSession(user.id);
  return NextResponse.json({ ok: true });
}
