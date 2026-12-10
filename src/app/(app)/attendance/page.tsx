import { requireUser } from "@/lib/auth";
import { getOpenRecord, listAllRecords, listOwnRecords, type AttendanceRecord } from "@/lib/attendance";
import { query } from "@/lib/db";
import { Badge, Button, Card, CardHeader, EmptyState, Input, PageHeader, Select } from "@/components/ui";
import { AttendanceButton } from "@/components/attendance/attendance-button";
import { CalendarCheck } from "lucide-react";
import { formatDuration } from "@/lib/utils";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Attendance" };

function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

/** work_date is a calendar date (no time zone), so format it in UTC to keep the same day. */
function formatWorkDate(d: string) {
  return new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function Duration({ r }: { r: AttendanceRecord }) {
  if (!r.check_out_at) return <Badge tone="good">In progress</Badge>;
  return <>{formatDuration(new Date(r.check_out_at).getTime() - new Date(r.check_in_at).getTime())}</>;
}

export default async function AttendancePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const open = await getOpenRecord(user.id);
  const mine = await listOwnRecords(user.id, 60);

  const isAdmin = user.role === "admin";
  const today = new Date();
  const valid = (s: string | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);
  const from = valid(sp.from) ?? isoDate(new Date(today.getTime() - 6 * 86400_000));
  const to = valid(sp.to) ?? isoDate(today);
  const employee = sp.employee && /^[0-9a-f-]{36}$/i.test(sp.employee) ? sp.employee : undefined;
  const all = isAdmin ? await listAllRecords(from, to, employee) : [];
  const people = isAdmin ? await query<{ id: string; name: string }>("SELECT id, name FROM users ORDER BY name") : [];

  return (
    <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 md:px-8 md:py-8">
      <PageHeader
        title="Attendance"
        description="Check in when you start work and check out when you finish. Attendance is separate from screen sharing."
        actions={<AttendanceButton checkedIn={Boolean(open)} />}
      />

      <Card className="mb-6">
        <CardHeader title="My attendance" description={open ? <>Checked in at <LocalTime value={open.check_in_at} mode="time" /></> : "Last 60 records"} />
        {mine.length ? (
          <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-line text-[11.5px] uppercase tracking-[0.05em] text-faint">
                <th className="px-4 py-2.5 font-medium">Date</th>
                <th className="px-3 py-2.5 font-medium">Check in</th>
                <th className="px-3 py-2.5 font-medium">Check out</th>
                <th className="px-3 py-2.5 font-medium">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {mine.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2.5">{formatWorkDate(r.work_date)}</td>
                  <td className="px-3 py-2.5 tabular-nums"><LocalTime value={r.check_in_at} mode="time" /></td>
                  <td className="px-3 py-2.5 tabular-nums"><LocalTime value={r.check_out_at} mode="time" /></td>
                  <td className="px-3 py-2.5 tabular-nums"><Duration r={r} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        ) : (
          <EmptyState icon={<CalendarCheck />} title="No attendance records yet" description="Your check-ins will appear here." />
        )}
      </Card>

      {isAdmin ? (
        <Card>
          <CardHeader title="All employees" description="Administrator view" />
          <form className="flex flex-wrap items-end gap-3 border-b border-line px-4 py-3" method="get">
            <label className="flex w-full flex-col gap-1 text-[12px] text-muted sm:w-auto">
              From
              <Input type="date" name="from" defaultValue={from} className="w-full sm:w-[150px]" />
            </label>
            <label className="flex w-full flex-col gap-1 text-[12px] text-muted sm:w-auto">
              To
              <Input type="date" name="to" defaultValue={to} className="w-full sm:w-[150px]" />
            </label>
            <label className="flex w-full flex-col gap-1 text-[12px] text-muted sm:w-auto">
              Employee
              <Select name="employee" defaultValue={employee ?? ""} className="w-full sm:w-[200px]">
                <option value="">Everyone</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
            </label>
            <Button type="submit">Apply</Button>
          </form>
          {all.length ? (
            <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-line text-[11.5px] uppercase tracking-[0.05em] text-faint">
                  <th className="px-4 py-2.5 font-medium">Employee</th>
                  <th className="px-3 py-2.5 font-medium">Date</th>
                  <th className="px-3 py-2.5 font-medium">Check in</th>
                  <th className="px-3 py-2.5 font-medium">Check out</th>
                  <th className="px-3 py-2.5 font-medium">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {all.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-medium">{r.user_name}</div>
                      <div className="text-[12px] text-muted">{r.department_name ?? "No department"}</div>
                    </td>
                    <td className="px-3 py-2.5">{formatWorkDate(r.work_date)}</td>
                    <td className="px-3 py-2.5 tabular-nums"><LocalTime value={r.check_in_at} mode="time" /></td>
                    <td className="px-3 py-2.5 tabular-nums"><LocalTime value={r.check_out_at} mode="time" /></td>
                    <td className="px-3 py-2.5 tabular-nums"><Duration r={r} /></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          ) : (
            <EmptyState title="No records in this period" />
          )}
        </Card>
      ) : null}
    </div>
  );
}
