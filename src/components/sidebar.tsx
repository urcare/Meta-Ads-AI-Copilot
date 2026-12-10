"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import {
  BookOpen,
  CalendarCheck,
  GraduationCap,
  Handshake,
  LayoutGrid,
  Loader2,
  LogOut,
  Megaphone,
  Menu,
  Search,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { cn, initials } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

// The link tapped last is highlighted immediately, before the next page arrives.
const NavState = createContext<{ pendingHref: string | null; onNavigate: (href: string) => void }>({
  pendingHref: null,
  onNavigate: () => {},
});

function PendingSpinner() {
  const { pending } = useLinkStatus();
  return pending ? <Loader2 className="ml-auto size-3.5 shrink-0 animate-spin text-muted" aria-hidden /> : null;
}

function NavLink({ item, nested }: { item: NavItem; nested?: boolean }) {
  const pathname = usePathname();
  const { pendingHref, onNavigate } = useContext(NavState);
  const here = pathname === item.href || pathname.startsWith(item.href + "/");
  const active = pendingHref ? pendingHref === item.href : here;
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        onNavigate(here ? "" : item.href);
      }}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex h-10 items-center gap-2.5 rounded-md px-2 text-[13px] active:bg-hover md:h-8",
        nested && "pl-3",
        active ? "bg-surface font-medium text-ink shadow-card ring-1 ring-line" : "text-ink-2 hover:bg-hover hover:text-ink",
      )}
    >
      <Icon className={cn("size-4 shrink-0", active ? "text-accent" : "text-muted group-hover:text-ink-2")} />
      <span className="truncate">{item.label}</span>
      <PendingSpinner />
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

  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  // The new page has arrived: show its real position and make sure the menu is closed.
  useEffect(() => {
    setPendingHref(null);
    setOpen(false);
  }, [pathname]);
  // Warm every menu destination up front (on phones the menu is hidden, so links
  // are not prefetched until it opens), making the first tap as quick as the rest.
  const menuHrefs = [
    "/dashboard",
    ...ads.map((i) => i.href),
    ...(has("sales") ? ["/sales"] : []),
    "/knowledge",
    "/skills",
    "/attendance",
    "/profile",
    ...(user.role === "admin" ? ["/admin/employees"] : []),
  ].join(",");
  useEffect(() => {
    for (const href of menuHrefs.split(",")) router.prefetch(href);
  }, [menuHrefs, router]);

  const nav = {
    pendingHref,
    onNavigate: (href: string) => {
      setPendingHref(href || null);
      setOpen(false);
    },
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  const panel = (
    <NavState.Provider value={nav}>
      <div className="flex h-14 items-center justify-between px-4">
        <Link href="/dashboard" aria-label="Dashboard">
          <Logo withText />
        </Link>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="flex size-9 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink md:hidden"
          aria-label="Close menu"
        >
          <X className="size-5" />
        </button>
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
    </NavState.Provider>
  );

  return (
    <>
      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between border-b border-line bg-canvas/95 px-3 backdrop-blur md:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex size-10 items-center justify-center rounded-md text-ink-2 hover:bg-hover"
          aria-label="Open menu"
          aria-expanded={open}
        >
          <Menu className="size-5" />
        </button>
        <Link href="/dashboard" aria-label="Dashboard">
          <Logo withText />
        </Link>
        <span className="flex size-10 items-center justify-center">
          <span className="flex size-7 items-center justify-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent">{initials(user.name)}</span>
        </span>
      </header>

      {/* Mobile drawer */}
      {open ? (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" className="absolute inset-0 bg-ink/30" aria-label="Close menu" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[min(280px,85vw)] flex-col bg-canvas shadow-pop">{panel}</aside>
        </div>
      ) : null}

      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-[232px] shrink-0 flex-col border-r border-line bg-canvas md:flex">{panel}</aside>
    </>
  );
}
