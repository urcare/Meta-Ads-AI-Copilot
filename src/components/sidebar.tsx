"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import {
  BookOpen,
  CalendarCheck,
  GraduationCap,
  Handshake,
  LayoutGrid,
  LogOut,
  Megaphone,
  Search,
  UserRound,
  Users,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { cn, initials } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

function NavLink({ item, nested }: { item: NavItem; nested?: boolean }) {
  const pathname = usePathname();
  const active = pathname === item.href || pathname.startsWith(item.href + "/");
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] transition-colors",
        nested && "pl-3",
        active ? "bg-surface font-medium text-ink shadow-card ring-1 ring-line" : "text-ink-2 hover:bg-hover hover:text-ink",
      )}
    >
      <Icon className={cn("size-4 shrink-0", active ? "text-accent" : "text-muted group-hover:text-ink-2")} />
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

function Section({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      {label ? <div className="px-2 pb-1 pt-3 text-[11px] font-medium uppercase tracking-[0.06em] text-faint">{label}</div> : null}
      {children}
    </div>
  );
}

export function Sidebar({
  user,
  expertSlugs,
}: {
  user: { name: string; email: string; role: "admin" | "employee"; department: string | null; jobTitle: string };
  expertSlugs: string[];
}) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const has = (slug: string) => expertSlugs.includes(slug);
  const ads: NavItem[] = [
    has("meta-ads") && { href: "/ads/meta", label: "Meta Ads", icon: Megaphone },
    has("google-ads") && { href: "/ads/google", label: "Google Ads", icon: Search },
  ].filter(Boolean) as NavItem[];

  async function signOut() {
    setSigningOut(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
    router.refresh();
  }

  return (
    <aside className="sticky top-0 flex h-dvh w-[232px] shrink-0 flex-col border-r border-line bg-canvas">
      <div className="flex h-14 items-center px-4">
        <Link href="/dashboard" aria-label="Dashboard">
          <Logo withText />
        </Link>
      </div>

      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 pb-4 scrollbar-thin" aria-label="Main">
        <Section>
          <NavLink item={{ href: "/dashboard", label: "Dashboard", icon: LayoutGrid }} />
        </Section>
        {ads.length ? (
          <Section label="Ads">
            {ads.map((i) => (
              <NavLink key={i.href} item={i} nested />
            ))}
          </Section>
        ) : null}
        {has("sales") ? (
          <Section label="Sales">
            <NavLink item={{ href: "/sales", label: "Sales", icon: Handshake }} nested />
          </Section>
        ) : null}
        <Section label="Workspace">
          <NavLink item={{ href: "/knowledge", label: "Knowledge Base", icon: BookOpen }} />
          <NavLink item={{ href: "/skills", label: "Skill Enhancement", icon: GraduationCap }} />
          <NavLink item={{ href: "/attendance", label: "Attendance", icon: CalendarCheck }} />
          <NavLink item={{ href: "/profile", label: "Profile", icon: UserRound }} />
        </Section>
        {user.role === "admin" ? (
          <Section label="Admin">
            <NavLink item={{ href: "/admin/employees", label: "Employees", icon: Users }} />
          </Section>
        ) : null}
      </nav>

      <div className="border-t border-line p-3">
        <div className="flex items-center gap-2.5 rounded-md px-1.5 py-1">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent">
            {initials(user.name)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12.5px] font-medium text-ink">{user.name}</div>
            <div className="truncate text-[11.5px] text-muted">
              {user.role === "admin" ? "Administrator" : user.jobTitle || "Employee"}
              {user.department ? ` · ${user.department}` : ""}
            </div>
          </div>
          <button
            onClick={signOut}
            disabled={signingOut}
            className="flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-ink"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
