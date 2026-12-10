import { requireAdmin } from "@/lib/auth";
import { query } from "@/lib/db";
import { EmployeesManager } from "@/components/admin/employees-manager";

export const metadata = { title: "Employees" };

export default async function EmployeesPage() {
  const me = await requireAdmin();
  const [users, departments] = await Promise.all([
    query<{ id: string; name: string; email: string; job_title: string; role: "admin" | "employee"; department_id: string | null; is_active: boolean; created_at: Date }>(
      "SELECT id, name, email, job_title, role, department_id, is_active, created_at FROM users ORDER BY is_active DESC, name",
    ),
    query<{ id: string; name: string }>("SELECT id, name FROM departments ORDER BY name"),
  ]);
  return <EmployeesManager meId={me.id} users={JSON.parse(JSON.stringify(users))} departments={departments} />;
}
