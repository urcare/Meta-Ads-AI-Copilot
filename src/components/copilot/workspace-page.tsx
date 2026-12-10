import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { canUseExpert, getExpertBySlug } from "@/lib/experts";
import { queryOne } from "@/lib/db";
import { EmptyState } from "@/components/ui";
import { Lock } from "lucide-react";
import { CopilotWorkspace } from "./workspace";

/** Server wrapper: checks access, then renders the real-time copilot workspace for one expert. */
export async function ExpertWorkspacePage({ slug }: { slug: string }) {
  const user = await requireUser();
  const expert = await getExpertBySlug(slug);
  if (!expert) notFound();
  if (!canUseExpert(user, expert)) {
    return (
      <div className="flex h-[calc(100dvh-3.5rem)] md:h-dvh items-center justify-center">
        <EmptyState
          icon={<Lock />}
          title="Not available for your department"
          description={`${expert.name} is assigned to the ${expert.department_name} department. Ask an administrator if you need access.`}
        />
      </div>
    );
  }
  if (!expert.enabled && user.role !== "admin") {
    return (
      <div className="flex h-[calc(100dvh-3.5rem)] md:h-dvh items-center justify-center">
        <EmptyState icon={<Lock />} title="This expert is currently disabled" description="An administrator has temporarily disabled this AI expert." />
      </div>
    );
  }
  const k = await queryOne<{ n: number }>(
    "SELECT count(*)::int AS n FROM knowledge_sources WHERE expert_id = $1 AND status = 'ready'",
    [expert.id],
  );
  return (
    <CopilotWorkspace
      expert={{
        slug: expert.slug,
        name: expert.name,
        professionalRole: expert.professional_role,
        specialization: expert.specialization,
        department: expert.department_name,
      }}
      knowledgeCount={k?.n ?? 0}
      aiConfigured={Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)}
      isAdmin={user.role === "admin"}
    />
  );
}
