import Link from "next/link";
import { ArrowRight, Clock, GraduationCap, Handshake, Megaphone, MessageSquare, Search, Sparkles } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { expertHref, listExpertsForUser } from "@/lib/experts";
import { listRecentSessions } from "@/lib/copilot";
import { getOpenRecord } from "@/lib/attendance";
import { query } from "@/lib/db";
import { Badge, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { AttendanceButton } from "@/components/attendance/attendance-button";
import { formatDuration } from "@/lib/utils";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Dashboard" };

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  "meta-ads": Megaphone,
  "google-ads": Search,
  sales: Handshake,
};

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default async function DashboardPage() {
  const user = await requireUser();
  const [experts, sessions, open] = await Promise.all([listExpertsForUser(user), listRecentSessions(user.id, 6), getOpenRecord(user.id)]);
  const counts = await query<{ expert_id: string; n: number }>(
    "SELECT expert_id, count(*)::int AS n FROM knowledge_sources WHERE status = 'ready' GROUP BY expert_id",
  );
  const knowledge = new Map(counts.map((c) => [c.expert_id, c.n]));

  return (
    <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 md:px-8 md:py-8">
      <PageHeader
        title={`${greeting()}, ${user.name.split(" ")[0]}`}
        description={<LocalTime value={new Date()} mode="date" />}
      />

      <Card className="mb-6 flex items-center justify-between gap-4 px-4 py-3.5">
        <div className="flex items-center gap-3">
          <div className="flex size-8 items-center justify-center rounded-md bg-subtle text-muted">
            <Clock className="size-4" />
          </div>
          <div>
            <p className="text-[13.5px] font-medium">{open ? <>Checked in at <LocalTime value={open.check_in_at} mode="time" /></> : "You are not checked in"}</p>
            <p className="text-[12.5px] text-muted">
              {open ? `Working for ${formatDuration(Date.now() - new Date(open.check_in_at).getTime())}` : "Check in to record your attendance for today."}
            </p>
          </div>
        </div>
        <AttendanceButton checkedIn={Boolean(open)} />
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Your AI experts" description="Share your screen with an expert for live guidance." />
          {experts.length ? (
            <ul className="divide-y divide-line">
              {experts.map((e) => {
                const Icon = ICONS[e.slug] ?? Sparkles;
                const n = knowledge.get(e.id) ?? 0;
                return (
                  <li key={e.id}>
                    <Link href={expertHref(e.slug)} className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-canvas">
                      <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
                        <Icon className="size-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[13.5px] font-medium">{e.name}</span>
                          {!e.enabled ? <Badge tone="warn">Disabled</Badge> : null}
                        </div>
                        <p className="truncate text-[12.5px] text-muted">
                          {e.professional_role} · {n ? `${n} knowledge ${n === 1 ? "source" : "sources"}` : "no company knowledge yet"}
                        </p>
                      </div>
                      <ArrowRight className="size-4 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-ink-2" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              icon={<Sparkles />}
              title="No AI experts assigned"
              description="Your department has no AI experts yet. Ask an administrator to assign you to a department."
            />
          )}
          {experts.length ? (
            <div className="border-t border-line px-4 py-3">
              <Link href="/skills" className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-accent hover:text-accent-hover">
                <GraduationCap className="size-3.5" /> Learn with an expert in Skill Enhancement
              </Link>
            </div>
          ) : null}
        </Card>

        <Card>
          <CardHeader title="Recent sessions" description="Your own copilot sessions. Only you can see these." />
          {sessions.length ? (
            <ul className="divide-y divide-line">
              {sessions.map((s) => (
                <li key={s.id} className="flex items-start gap-3 px-4 py-3">
                  <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-subtle text-muted">
                    {s.mode === "mentor" ? <GraduationCap className="size-3.5" /> : <MessageSquare className="size-3.5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">
                      {s.expert_name}
                      <span className="font-normal text-muted"> · {s.mode === "mentor" ? "Skill session" : "Screen session"}</span>
                    </p>
                    <p className="truncate text-[12.5px] text-muted">{s.goal || "No goal set"}</p>
                  </div>
                  <div className="shrink-0 text-right text-[12px] text-muted">
                    <div><LocalTime value={s.started_at} /></div>
                    <div className="text-faint">
                      {s.suggestion_count} guidance · {s.message_count} messages
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<MessageSquare />} title="No sessions yet" description="Sessions appear here after you work with an AI expert." />
          )}
        </Card>
      </div>
    </div>
  );
}
