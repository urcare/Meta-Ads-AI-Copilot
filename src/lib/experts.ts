import { query, queryOne } from "@/lib/db";
import type { SessionUser } from "@/lib/auth";

export interface Expert {
  id: string;
  slug: string;
  department_id: string;
  department_name: string;
  name: string;
  specialization: string;
  professional_role: string;
  system_prompt: string;
  response_instructions: string;
  recommendation_guidelines: string;
  enabled: boolean;
  updated_at: Date;
}

/** Where each expert's workspace lives in the navigation. Other experts use /copilot/[slug]. */
export const EXPERT_ROUTES: Record<string, string> = {
  "meta-ads": "/ads/meta",
  "google-ads": "/ads/google",
  sales: "/sales",
};

export function expertHref(slug: string): string {
  return EXPERT_ROUTES[slug] ?? `/copilot/${slug}`;
}

const SELECT = `SELECT e.*, d.name AS department_name FROM experts e JOIN departments d ON d.id = e.department_id`;

export async function getExpertBySlug(slug: string): Promise<Expert | null> {
  return queryOne<Expert>(`${SELECT} WHERE e.slug = $1`, [slug]);
}

export async function getExpertById(id: string): Promise<Expert | null> {
  return queryOne<Expert>(`${SELECT} WHERE e.id = $1`, [id]);
}

export async function listAllExperts(): Promise<Expert[]> {
  return query<Expert>(`${SELECT} ORDER BY d.name, e.name`);
}

export function canUseExpert(user: SessionUser, expert: Pick<Expert, "department_id" | "enabled">): boolean {
  if (user.role === "admin") return true;
  return expert.enabled && expert.department_id === user.departmentId;
}

/** Experts the user may work with, in display order. */
export async function listExpertsForUser(user: SessionUser): Promise<Expert[]> {
  const all = await listAllExperts();
  return all.filter((e) => canUseExpert(user, e) && (e.enabled || user.role === "admin"));
}
