import { NextResponse } from "next/server";
import { guardApi, jsonError } from "@/lib/api";
import { query } from "@/lib/db";
import { getExpertById } from "@/lib/experts";

const LIMITS = {
  name: 80,
  specialization: 200,
  professional_role: 120,
  system_prompt: 30_000,
  response_instructions: 10_000,
  recommendation_guidelines: 10_000,
} as const;

/** Update an expert's professional profile and instructions. Administrators only. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guardApi(req, { admin: true });
  if (g.error) return g.error;
  const { id } = await ctx.params;
  const expert = /^[0-9a-f-]{36}$/i.test(id) ? await getExpertById(id) : null;
  if (!expert) return jsonError(404, "Expert not found.");

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return jsonError(400, "Invalid request.");

  const next: Record<keyof typeof LIMITS, string> = {
    name: expert.name,
    specialization: expert.specialization,
    professional_role: expert.professional_role,
    system_prompt: expert.system_prompt,
    response_instructions: expert.response_instructions,
    recommendation_guidelines: expert.recommendation_guidelines,
  };
  for (const key of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    const v = body[key];
    if (v === undefined) continue;
    if (typeof v !== "string") return jsonError(400, `Invalid ${key}.`);
    if (v.length > LIMITS[key]) return jsonError(400, `${key.replace(/_/g, " ")} is too long (max ${LIMITS[key]} characters).`);
    next[key] = v.trim();
  }
  if (!next.name || !next.professional_role || !next.system_prompt) {
    return jsonError(400, "Name, professional role and system prompt are required.");
  }
  const enabled = typeof body.enabled === "boolean" ? body.enabled : expert.enabled;

  await query(
    `UPDATE experts SET name = $2, specialization = $3, professional_role = $4, system_prompt = $5,
            response_instructions = $6, recommendation_guidelines = $7, enabled = $8, updated_by = $9, updated_at = now()
      WHERE id = $1`,
    [id, next.name, next.specialization, next.professional_role, next.system_prompt, next.response_instructions, next.recommendation_guidelines, enabled, g.user.id],
  );
  return NextResponse.json({ ok: true });
}
