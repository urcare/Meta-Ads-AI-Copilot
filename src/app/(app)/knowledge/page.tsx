import Link from "next/link";
import { ArrowRight, BookOpen, Building2 } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { listExpertsForUser } from "@/lib/experts";
import { query } from "@/lib/db";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Knowledge Base" };

export default async function KnowledgePage() {
  const user = await requireUser();
  const experts = await listExpertsForUser(user);
  const stats = await query<{ expert_id: string | null; total: number; ready: number; last: Date | null }>(
    `SELECT expert_id, count(*)::int AS total, count(*) FILTER (WHERE status = 'ready')::int AS ready, max(updated_at) AS last
       FROM knowledge_sources GROUP BY expert_id`,
  );
  const byExpert = new Map(stats.map((s) => [s.expert_id, s]));
  const brand = stats.find((s) => s.expert_id === null);
  return (
    <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 md:px-8 md:py-8">
      <PageHeader
        title="Knowledge Base"
        description={
          user.role === "admin"
            ? "The brand dataset is shared by every AI expert. Each expert also has its own knowledge base and instructions, which other experts never see."
            : "Company knowledge the AI experts use when guiding you."
        }
      />
      <Card className="mb-6">
        <Link href="/knowledge/brand" className="group flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-canvas">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
            <Building2 className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-medium">Brand dataset</p>
            <p className="text-[12.5px] text-muted">Shared by every AI expert · brand, products, prices, offers, policies</p>
          </div>
          <div className="text-right text-[12.5px] text-muted">
            <div>
              {brand?.ready ?? 0} {(brand?.ready ?? 0) === 1 ? "source" : "sources"} ready
            </div>
            <div className="text-faint">{brand?.last ? <>Updated <LocalTime value={brand.last} /></> : "No sources yet"}</div>
          </div>
          <ArrowRight className="size-4 text-faint transition-transform group-hover:translate-x-0.5" />
        </Link>
      </Card>

      <h2 className="mb-2 px-1 text-[12px] font-medium uppercase tracking-[0.06em] text-faint">Expert datasets</h2>
      <Card>
        {experts.length ? (
          <ul className="divide-y divide-line">
            {experts.map((e) => {
              const s = byExpert.get(e.id);
              return (
                <li key={e.id}>
                  <Link href={`/knowledge/${e.slug}`} className="group flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-canvas">
                    <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-subtle text-muted">
                      <BookOpen className="size-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-medium">{e.name}</p>
                      <p className="text-[12.5px] text-muted">{e.department_name} · {e.professional_role}</p>
                    </div>
                    <div className="text-right text-[12.5px] text-muted">
                      <div>
                        {s?.ready ?? 0} {(s?.ready ?? 0) === 1 ? "source" : "sources"} ready
                        {s && s.total > s.ready ? <span className="text-faint"> · {s.total - s.ready} other</span> : null}
                      </div>
                      <div className="text-faint">{s?.last ? <>Updated <LocalTime value={s.last} /></> : "No sources yet"}</div>
                    </div>
                    <ArrowRight className="size-4 text-faint transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState icon={<BookOpen />} title="No AI experts available" description="You are not assigned to a department with AI experts." />
        )}
      </Card>
    </div>
  );
}
