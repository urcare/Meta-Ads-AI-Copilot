import { query, queryOne } from "@/lib/db";

export interface AttendanceRecord {
  id: string;
  user_id: string;
  work_date: string;
  check_in_at: Date;
  check_out_at: Date | null;
}

export interface AttendanceRow extends AttendanceRecord {
  user_name: string;
  department_name: string | null;
}

export async function getOpenRecord(userId: string): Promise<AttendanceRecord | null> {
  return queryOne<AttendanceRecord>(
    "SELECT id, user_id, work_date::text AS work_date, check_in_at, check_out_at FROM attendance_records WHERE user_id = $1 AND check_out_at IS NULL",
    [userId],
  );
}

/**
 * `localDate` is the employee's calendar date (YYYY-MM-DD) from their browser; it is
 * accepted only within one day of the server's date, otherwise the server date is used.
 */
export async function checkIn(userId: string, localDate: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  if (await getOpenRecord(userId)) return { ok: false, error: "You are already checked in." };
  const valid = localDate && /^\d{4}-\d{2}-\d{2}$/.test(localDate) && Math.abs(Date.parse(localDate + "T12:00:00Z") - Date.now()) < 36 * 3600_000;
  try {
    await query("INSERT INTO attendance_records (user_id, work_date) VALUES ($1, COALESCE($2::date, CURRENT_DATE))", [userId, valid ? localDate : null]);
    return { ok: true };
  } catch {
    return { ok: false, error: "You are already checked in." };
  }
}

export async function checkOut(userId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const rows = await query("UPDATE attendance_records SET check_out_at = now() WHERE user_id = $1 AND check_out_at IS NULL RETURNING id", [userId]);
  return rows.length ? { ok: true } : { ok: false, error: "You are not checked in." };
}

export async function listOwnRecords(userId: string, limit = 60): Promise<AttendanceRecord[]> {
  return query<AttendanceRecord>(
    `SELECT id, user_id, work_date::text AS work_date, check_in_at, check_out_at
       FROM attendance_records WHERE user_id = $1 ORDER BY check_in_at DESC LIMIT $2`,
    [userId, limit],
  );
}

/** All employees' records in a date range (administrators only — enforced by callers). */
export async function listAllRecords(from: string, to: string, userId?: string): Promise<AttendanceRow[]> {
  const params: unknown[] = [from, to];
  let filter = "";
  if (userId) {
    params.push(userId);
    filter = "AND a.user_id = $3";
  }
  return query<AttendanceRow>(
    `SELECT a.id, a.user_id, a.work_date::text AS work_date, a.check_in_at, a.check_out_at,
            u.name AS user_name, d.name AS department_name
       FROM attendance_records a
       JOIN users u ON u.id = a.user_id
       LEFT JOIN departments d ON d.id = u.department_id
      WHERE a.work_date BETWEEN $1::date AND $2::date ${filter}
      ORDER BY a.check_in_at DESC
      LIMIT 2000`,
    params,
  );
}
