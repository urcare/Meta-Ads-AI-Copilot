"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Users } from "lucide-react";
import { Alert, Badge, Button, Card, Dialog, EmptyState, Field, Input, PageHeader, Select } from "@/components/ui";
import { initials, readApiError } from "@/lib/utils";
import { LocalTime } from "@/components/local-time";

interface Employee {
  id: string;
  name: string;
  email: string;
  job_title: string;
  role: "admin" | "employee";
  department_id: string | null;
  is_active: boolean;
  created_at: string;
}

export function EmployeesManager({ users, departments, meId }: { users: Employee[]; departments: { id: string; name: string }[]; meId: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Employee | "new" | null>(null);
  const dept = (id: string | null) => departments.find((d) => d.id === id)?.name ?? "—";

  return (
    <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 md:px-8 md:py-8">
      <PageHeader
        title="Employees"
        description="Manage who can sign in, their department and their access. Department decides which AI experts an employee can use."
        actions={
          <Button variant="primary" onClick={() => setEditing("new")}>
            <Plus /> Add employee
          </Button>
        }
      />
      <Card>
        {users.length ? (
          <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-line text-[11.5px] uppercase tracking-[0.05em] text-faint">
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-3 py-2.5 font-medium">Department</th>
                <th className="px-3 py-2.5 font-medium">Access</th>
                <th className="px-3 py-2.5 font-medium">Added</th>
                <th className="w-12 px-3 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {users.map((u) => (
                <tr key={u.id} className={u.is_active ? "" : "opacity-55"}>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-subtle text-[11px] font-semibold text-ink-2">{initials(u.name)}</span>
                      <div className="min-w-0">
                        <div className="font-medium">
                          {u.name}
                          {u.id === meId ? <span className="font-normal text-faint"> (you)</span> : null}
                        </div>
                        <div className="truncate text-[12px] text-muted">
                          {u.email}
                          {u.job_title ? ` · ${u.job_title}` : ""}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">{dept(u.department_id)}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex gap-1">
                      {u.role === "admin" ? <Badge tone="accent">Admin</Badge> : <Badge>Employee</Badge>}
                      {!u.is_active ? <Badge tone="bad">Deactivated</Badge> : null}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-[12.5px] text-muted"><LocalTime value={u.created_at} /></td>
                  <td className="px-3 py-2.5">
                    <Button variant="ghost" size="icon-sm" onClick={() => setEditing(u)} aria-label={`Edit ${u.name}`}>
                      <Pencil />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        ) : (
          <EmptyState icon={<Users />} title="No employees" />
        )}
      </Card>
      <EmployeeDialog
        key={editing === "new" ? "new" : editing?.id ?? "none"}
        employee={editing}
        departments={departments}
        isSelf={editing !== "new" && editing?.id === meId}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          router.refresh();
        }}
      />
    </div>
  );
}

function EmployeeDialog({ employee, departments, isSelf, onClose, onSaved }: {
  employee: Employee | "new" | null;
  departments: { id: string; name: string }[];
  isSelf: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = employee === "new";
  const e = employee && employee !== "new" ? employee : null;
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const payload = {
      name: f.get("name"),
      email: f.get("email"),
      jobTitle: f.get("jobTitle"),
      departmentId: f.get("departmentId"),
      role: f.get("role"),
      password: f.get("password") || undefined,
      isActive: isNew ? undefined : f.get("isActive") === "on",
    };
    setSaving(true);
    setError(null);
    const res = await fetch(isNew ? "/api/admin/employees" : `/api/admin/employees/${e!.id}`, {
      method: isNew ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    setSaving(false);
    if (!res.ok) {
      setError(await readApiError(res));
      return;
    }
    onSaved();
  }

  return (
    <Dialog
      open={employee !== null}
      onClose={onClose}
      title={isNew ? "Add employee" : "Edit employee"}
      description={isNew ? "Share the email and initial password with the employee securely." : e?.email}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="employee-form" loading={saving}>
            {isNew ? "Create account" : "Save"}
          </Button>
        </>
      }
    >
      <form id="employee-form" onSubmit={submit} className="flex flex-col gap-4">
        {error ? <Alert>{error}</Alert> : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Full name" htmlFor="emp-name">
            <Input id="emp-name" name="name" defaultValue={e?.name} required maxLength={120} />
          </Field>
          <Field label="Job title" htmlFor="emp-title">
            <Input id="emp-title" name="jobTitle" defaultValue={e?.job_title} maxLength={120} placeholder="e.g. Ads Executive" />
          </Field>
        </div>
        {isNew ? (
          <Field label="Work email" htmlFor="emp-email">
            <Input id="emp-email" name="email" type="email" required autoComplete="off" />
          </Field>
        ) : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Department" htmlFor="emp-dept">
            <Select id="emp-dept" name="departmentId" defaultValue={e?.department_id ?? ""}>
              <option value="">No department</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Access" htmlFor="emp-role">
            <Select id="emp-role" name="role" defaultValue={e?.role ?? "employee"} disabled={isSelf}>
              <option value="employee">Employee</option>
              <option value="admin">Administrator</option>
            </Select>
            {isSelf ? <input type="hidden" name="role" value="admin" /> : null}
          </Field>
        </div>
        <Field
          label={isNew ? "Initial password" : "Reset password"}
          htmlFor="emp-password"
          hint={isNew ? "At least 10 characters, with letters and numbers." : "Leave empty to keep the current password. Resetting signs the employee out."}
        >
          <Input id="emp-password" name="password" type="password" autoComplete="new-password" required={isNew} minLength={10} />
        </Field>
        {!isNew ? (
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" name="isActive" defaultChecked={e?.is_active} disabled={isSelf} className="size-4 accent-[var(--color-accent)]" />
            Account active
            {isSelf ? <input type="hidden" name="isActive" value="on" /> : null}
          </label>
        ) : null}
      </form>
    </Dialog>
  );
}
