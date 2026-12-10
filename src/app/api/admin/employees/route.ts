import { NextResponse } from "next/server";
import { guardApi, jsonError } from "@/lib/api";
import { queryOne } from "@/lib/db";
import { hashPassword, validatePasswordStrength } from "@/lib/auth";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Create an employee account. Administrators only. */
export async function POST(req: Request) {
  const g = await guardApi(req, { admin: true });
  if (g.error) return g.error;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const name = typeof b?.name === "string" ? b.name.trim().slice(0, 120) : "";
  const email = typeof b?.email === "string" ? b.email.trim().toLowerCase() : "";
  const password = typeof b?.password === "string" ? b.password : "";
  const jobTitle = typeof b?.jobTitle === "string" ? b.jobTitle.trim().slice(0, 120) : "";
  const role = b?.role === "admin" ? "admin" : "employee";
  const departmentId = typeof b?.departmentId === "string" && b.departmentId ? b.departmentId : null;

  if (!name) return jsonError(400, "Name is required.");
  if (!EMAIL_RE.test(email)) return jsonError(400, "Enter a valid email address.");
  const weak = validatePasswordStrength(password);
  if (weak) return jsonError(400, weak);
  if (departmentId) {
    const d = await queryOne("SELECT id FROM departments WHERE id = $1", [departmentId]);
    if (!d) return jsonError(400, "Unknown department.");
  } else if (role === "employee") {
    return jsonError(400, "Employees need a department to access AI experts.");
  }

  const exists = await queryOne("SELECT id FROM users WHERE email = $1", [email]);
  if (exists) return jsonError(409, "An account with this email already exists.");

  const user = await queryOne<{ id: string }>(
    `INSERT INTO users (email, name, password_hash, role, job_title, department_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [email, name, await hashPassword(password), role, jobTitle, departmentId],
  );
  return NextResponse.json({ id: user!.id }, { status: 201 });
}
