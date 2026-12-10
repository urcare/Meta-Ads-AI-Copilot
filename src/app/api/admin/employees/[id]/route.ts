import { NextResponse } from "next/server";
import { guardApi, jsonError } from "@/lib/api";
import { query, queryOne } from "@/lib/db";
import { hashPassword, validatePasswordStrength } from "@/lib/auth";

/** Update an employee's profile, role, department, status or password. Administrators only. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guardApi(req, { admin: true });
  if (g.error) return g.error;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return jsonError(404, "Employee not found.");
  const current = await queryOne<{ id: string; name: string; role: string; job_title: string; department_id: string | null; is_active: boolean }>(
    "SELECT id, name, role, job_title, department_id, is_active FROM users WHERE id = $1",
    [id],
  );
  if (!current) return jsonError(404, "Employee not found.");

  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return jsonError(400, "Invalid request.");

  const name = typeof b.name === "string" && b.name.trim() ? b.name.trim().slice(0, 120) : current.name;
  const jobTitle = typeof b.jobTitle === "string" ? b.jobTitle.trim().slice(0, 120) : current.job_title;
  const role = b.role === "admin" || b.role === "employee" ? b.role : current.role;
  const isActive = typeof b.isActive === "boolean" ? b.isActive : current.is_active;
  let departmentId = current.department_id;
  if (b.departmentId !== undefined) {
    departmentId = typeof b.departmentId === "string" && b.departmentId ? b.departmentId : null;
    if (departmentId && !(await queryOne("SELECT id FROM departments WHERE id = $1", [departmentId]))) {
      return jsonError(400, "Unknown department.");
    }
  }

  // Never let an administrator lock themselves (and possibly everyone) out.
  if (id === g.user.id && (role !== "admin" || !isActive)) {
    return jsonError(400, "You cannot remove your own administrator access or deactivate yourself.");
  }

  await query(
    "UPDATE users SET name = $2, job_title = $3, role = $4, department_id = $5, is_active = $6, updated_at = now() WHERE id = $1",
    [id, name, jobTitle, role, departmentId, isActive],
  );

  if (typeof b.password === "string" && b.password) {
    const weak = validatePasswordStrength(b.password);
    if (weak) return jsonError(400, weak);
    await query("UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1", [id, await hashPassword(b.password)]);
    await query("DELETE FROM auth_sessions WHERE user_id = $1", [id]);
  }
  if (!isActive) await query("DELETE FROM auth_sessions WHERE user_id = $1", [id]);

  return NextResponse.json({ ok: true });
}
