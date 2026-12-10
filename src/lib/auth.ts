import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { query, queryOne } from "@/lib/db";

export const SESSION_COOKIE = "copilot_session";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: "admin" | "employee";
  jobTitle: string;
  departmentId: string | null;
  departmentName: string | null;
  departmentSlug: string | null;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 10) return "Password must be at least 10 characters.";
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return "Password must contain letters and numbers.";
  return null;
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function sessionTtlHours(): number {
  const n = Number(process.env.SESSION_TTL_HOURS ?? 12);
  return Number.isFinite(n) && n > 0 ? n : 12;
}

export async function createSession(userId: string): Promise<void> {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + sessionTtlHours() * 3600_000);
  await query("INSERT INTO auth_sessions (id, user_id, expires_at) VALUES ($1, $2, $3)", [hashToken(token), userId, expires]);
  // Opportunistic cleanup of expired sessions.
  await query("DELETE FROM auth_sessions WHERE expires_at < now()");
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    expires,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await query("DELETE FROM auth_sessions WHERE id = $1", [hashToken(token)]);
  jar.delete(SESSION_COOKIE);
}

/** Current user for this request, or null. Memoised per request. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 200) return null;
  const row = await queryOne<{
    id: string;
    email: string;
    name: string;
    role: "admin" | "employee";
    job_title: string;
    department_id: string | null;
    department_name: string | null;
    department_slug: string | null;
  }>(
    `SELECT u.id, u.email, u.name, u.role, u.job_title, u.department_id,
            d.name AS department_name, d.slug AS department_slug
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN departments d ON d.id = u.department_id
      WHERE s.id = $1 AND s.expires_at > now() AND u.is_active`,
    [hashToken(token)],
  );
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    jobTitle: row.job_title,
    departmentId: row.department_id,
    departmentName: row.department_name,
    departmentSlug: row.department_slug,
  };
});

/** For pages and server actions: redirects to /login when signed out. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/dashboard");
  return user;
}

// ── Login throttling (per email + IP, in memory) ──
const attempts = new Map<string, { count: number; first: number }>();
const WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 8;

export function isLoginThrottled(key: string): boolean {
  const entry = attempts.get(key);
  if (!entry) return false;
  if (Date.now() - entry.first > WINDOW_MS) {
    attempts.delete(key);
    return false;
  }
  return entry.count >= MAX_ATTEMPTS;
}

export function recordLoginFailure(key: string): void {
  const entry = attempts.get(key);
  if (!entry || Date.now() - entry.first > WINDOW_MS) attempts.set(key, { count: 1, first: Date.now() });
  else entry.count += 1;
}

export function clearLoginFailures(key: string): void {
  attempts.delete(key);
}
