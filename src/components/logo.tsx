import { cn } from "@/lib/utils";

export function Logo({ className, withText = false }: { className?: string; withText?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span className="flex size-7 items-center justify-center rounded-md bg-ink text-white shadow-card">
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <rect x="3" y="4" width="18" height="13" rx="2" />
          <path d="M8 21h8" />
          <circle cx="12" cy="10.5" r="2" fill="currentColor" stroke="none" />
        </svg>
      </span>
      {withText ? <span className="text-[14px] font-semibold tracking-[-0.01em] text-ink">Copilot</span> : null}
    </span>
  );
}
