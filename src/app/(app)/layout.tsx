import { requireUser } from "@/lib/auth";
import { listExpertsForUser } from "@/lib/experts";
import { Sidebar } from "@/components/sidebar";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const experts = await listExpertsForUser(user);
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <Sidebar
        user={{ name: user.name, email: user.email, role: user.role, department: user.departmentName, jobTitle: user.jobTitle }}
        expertSlugs={experts.map((e) => e.slug)}
      />
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
