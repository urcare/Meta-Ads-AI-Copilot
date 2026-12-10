import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { canUseExpert, expertHref, getExpertBySlug } from "@/lib/experts";
import { query } from "@/lib/db";
import type { KnowledgeSource } from "@/lib/rag/knowledge";
import { KNOWLEDGE_CATEGORIES, SOURCE_LIST_COLUMNS } from "@/lib/rag/knowledge";
import { KnowledgeManager } from "@/components/knowledge/knowledge-manager";

export default async function ExpertKnowledgePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser();
  const isAdmin = user.role === "admin";
  const categories = KNOWLEDGE_CATEGORIES.map((c) => ({ value: c.value, label: c.label }));

  if (slug === "brand") {
    const sources = await query<KnowledgeSource>(`SELECT ${SOURCE_LIST_COLUMNS} FROM knowledge_sources WHERE expert_id IS NULL ORDER BY created_at DESC`);
    return (
      <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 md:px-8 md:py-8">
        <Link href="/knowledge" className="mb-3 inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-ink">
          <ChevronLeft className="size-3.5" /> Knowledge Base
        </Link>
        <KnowledgeManager
          isAdmin={isAdmin}
          categories={categories}
          expert={{
            id: "brand",
            slug: "brand",
            name: "Brand dataset",
            department: "Shared by every AI expert",
            professional_role: "Company-wide information such as the brand, products, prices, offers and policies",
            specialization: "",
            enabled: true,
            system_prompt: "",
            response_instructions: "",
            recommendation_guidelines: "",
            updated_at: new Date().toISOString(),
          }}
          initialSources={JSON.parse(JSON.stringify(sources))}
        />
      </div>
    );
  }

  const expert = await getExpertBySlug(slug);
  if (!expert || !canUseExpert(user, expert)) notFound();
  const sources = await query<KnowledgeSource>(`SELECT ${SOURCE_LIST_COLUMNS} FROM knowledge_sources WHERE expert_id = $1 ORDER BY created_at DESC`, [expert.id]);
  return (
    <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 md:px-8 md:py-8">
      <Link href="/knowledge" className="mb-3 inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-ink">
        <ChevronLeft className="size-3.5" /> Knowledge Base
      </Link>
      <KnowledgeManager
        isAdmin={isAdmin}
        workspaceHref={expertHref(expert.slug)}
        categories={categories}
        expert={{
          id: expert.id,
          slug: expert.slug,
          name: expert.name,
          department: expert.department_name,
          professional_role: expert.professional_role,
          specialization: expert.specialization,
          enabled: expert.enabled,
          // Instructions are only sent to administrators.
          system_prompt: isAdmin ? expert.system_prompt : "",
          response_instructions: isAdmin ? expert.response_instructions : "",
          recommendation_guidelines: isAdmin ? expert.recommendation_guidelines : "",
          updated_at: expert.updated_at.toISOString(),
        }}
        initialSources={JSON.parse(JSON.stringify(sources))}
      />
    </div>
  );
}
