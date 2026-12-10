"use client";

/** Formats a timestamp in the viewer's own time zone (server rendering would use the server's). */
export function LocalTime({ value, mode = "datetime" }: { value: string | Date | null | undefined; mode?: "datetime" | "time" | "date" }) {
  if (!value) return <>—</>;
  const d = new Date(value);
  const text =
    mode === "time"
      ? d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
      : mode === "date"
        ? d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" })
        : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return (
    <time dateTime={d.toISOString()} suppressHydrationWarning>
      {text}
    </time>
  );
}
