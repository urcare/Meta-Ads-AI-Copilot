import { NextResponse } from "next/server";
import { guardApi, jsonError } from "@/lib/api";
import { checkIn, checkOut } from "@/lib/attendance";

/** Check in or check out the signed-in employee. */
export async function POST(req: Request) {
  const g = await guardApi(req);
  if (g.error) return g.error;
  const b = (await req.json().catch(() => null)) as { action?: unknown; localDate?: unknown } | null;
  if (b?.action === "check_in") {
    const r = await checkIn(g.user.id, typeof b.localDate === "string" ? b.localDate : null);
    return r.ok ? NextResponse.json(r) : jsonError(409, r.error);
  }
  if (b?.action === "check_out") {
    const r = await checkOut(g.user.id);
    return r.ok ? NextResponse.json(r) : jsonError(409, r.error);
  }
  return jsonError(400, "Unknown action.");
}
