import { GraduationCap } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { listExpertsForUser } from "@/lib/experts";
import { EmptyState } from "@/components/ui";
import { MentorChat } from "@/components/skills/mentor-chat";

export const metadata = { title: "Skill Enhancement" };

export default async function SkillsPage() {
  const user = await requireUser();
  const experts = (await listExpertsForUser(user)).filter((e) => e.enabled);
  if (!experts.length) {
    return (
      <div className="flex h-[calc(100dvh-3.5rem)] md:h-dvh items-center justify-center">
        <EmptyState icon={<GraduationCap />} title="No AI experts available" description="You are not assigned to a department with AI experts yet." />
      </div>
    );
  }
  return (
    <MentorChat
      experts={experts.map((e) => ({ slug: e.slug, name: e.name, role: e.professional_role, specialization: e.specialization }))}
      aiConfigured={Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)}
    />
  );
}
