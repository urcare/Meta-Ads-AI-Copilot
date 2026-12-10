"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogIn, LogOut } from "lucide-react";
import { Button } from "@/components/ui";
import { readApiError } from "@/lib/utils";

export function AttendanceButton({ checkedIn }: { checkedIn: boolean }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function act() {
    setLoading(true);
    setError(null);
    const res = await fetch("/api/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: checkedIn ? "check_out" : "check_in",
        localDate: new Date().toLocaleDateString("en-CA"), // YYYY-MM-DD in the employee's time zone
      }),
    });
    if (!res.ok) setError(await readApiError(res));
    setLoading(false);
    router.refresh();
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant={checkedIn ? "secondary" : "primary"} onClick={act} loading={loading}>
        {checkedIn ? <LogOut /> : <LogIn />}
        {checkedIn ? "Check out" : "Check in"}
      </Button>
      {error ? <span className="text-[12px] text-bad">{error}</span> : null}
    </div>
  );
}
