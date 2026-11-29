"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Compass,
  ClipboardCheck,
  Target,
  Map,
  FolderKanban,
  Briefcase,
  UserCircle,
  Sparkles,
  LogOut,
  Menu,
  X,
  MessageSquare,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { JourneyStepper, type JourneyStatus } from "@/components/layout/journey-stepper";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MentorDrawer } from "@/components/ai/mentor-drawer";

export interface ShellUser {
  id: string;
  name: string;
  email: string;
  xp: number;
  isDemo: boolean;
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/careers", label: "Careers", icon: Compass },
  { href: "/assessment", label: "Assessment", icon: ClipboardCheck },
  { href: "/gaps", label: "Skill Gaps", icon: Target },
  { href: "/roadmap", label: "Roadmap", icon: Map },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/opportunities", label: "Opportunities", icon: Briefcase },
  { href: "/profile", label: "Profile", icon: UserCircle },
];

const MOBILE_TABS = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard },
  { href: "/careers", label: "Careers", icon: Compass },
  { href: "/gaps", label: "Gaps", icon: Target },
  { href: "/roadmap", label: "Roadmap", icon: Map },
  { href: "/projects", label: "Projects", icon: FolderKanban },
];

export function AppShell({
  user,
  journey,
  targetRoleName,
  children,
}: {
  user: ShellUser;
  journey: JourneyStatus;
  targetRoleName?: string | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [mentorOpen, setMentorOpen] = React.useState(false);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="flex min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--card)] lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-[var(--border)] px-5">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--primary)] text-white shadow-xs">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <span className="text-base font-bold tracking-tight">PathFinder</span>
              <span className="ml-1 rounded bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-foreground)]">
                AI
              </span>
            </div>
          </Link>
        </div>

        {targetRoleName && (
          <div className="mx-3 mt-4 rounded-xl border border-[var(--border)] bg-[var(--muted)]/60 p-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--muted-foreground)]">
              Target Goal
            </p>
            <p className="mt-0.5 truncate text-sm font-semibold text-[var(--foreground)]">
              {targetRoleName}
            </p>
          </div>
        )}

        <nav aria-label="Main navigation" className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-[var(--primary)] text-[var(--primary-foreground)] shadow-xs"
                    : "text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-[var(--border)] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{user.name}</p>
              <p className="truncate text-xs text-[var(--muted-foreground)]">
                {user.xp} XP
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleLogout}
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Nav */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="flex h-full w-72 flex-col bg-[var(--card)] p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--primary)] text-white">
                  <Sparkles className="h-4 w-4" />
                </div>
                <span className="font-bold">PathFinder AI</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1.5 hover:bg-[var(--muted)]"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="mt-4 flex-1 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active =
                  pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium",
                      active
                        ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                        : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <Button
              type="button"
              variant="outline"
              onClick={handleLogout}
              className="mt-4 w-full justify-start"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign out</span>
            </Button>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[var(--border)] bg-[var(--card)]/90 px-4 backdrop-blur-xs lg:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-2 text-[var(--foreground)] hover:bg-[var(--muted)] lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <Link href="/dashboard" className="flex shrink-0 items-center gap-2 whitespace-nowrap lg:hidden">
              <Sparkles className="h-5 w-5 shrink-0 text-[var(--primary)]" />
              <span className="font-bold whitespace-nowrap">PathFinder AI</span>
            </Link>
            <div className="hidden items-center gap-2 lg:flex">
              {user.isDemo && (
                <Badge variant="secondary">Demo Student Mode</Badge>
              )}
              <Badge variant="outline">{user.xp} XP</Badge>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <ThemeToggle />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setMentorOpen(true)}
              className="hidden sm:inline-flex"
            >
              <MessageSquare className="h-4 w-4 text-[var(--primary)]" />
              <span>Ask Mentor</span>
            </Button>
            <Link
              href="/profile"
              className="flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--muted)]/50 px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--muted)] sm:gap-2 sm:px-3"
            >
              <UserCircle className="h-4 w-4 shrink-0 text-[var(--primary)]" />
              <span className="max-w-[74px] truncate sm:max-w-[120px]">{user.name}</span>
            </Link>
          </div>
        </header>

        <JourneyStepper journey={journey} />

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-24 lg:px-6 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Floating Ask Mentor Button */}
      <button
        type="button"
        onClick={() => setMentorOpen(true)}
        aria-label="Ask AI Mentor"
        className="no-print fixed bottom-20 right-4 z-40 flex items-center gap-2 rounded-full bg-[var(--primary)] px-4 py-3 text-sm font-semibold text-[var(--primary-foreground)] shadow-lg transition-transform hover:scale-105 lg:bottom-6 lg:right-6 cursor-pointer"
      >
        <MessageSquare className="h-4 w-4" />
        <span className="hidden sm:inline">Ask Mentor</span>
      </button>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="no-print fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[var(--border)] bg-[var(--card)]/95 py-1.5 backdrop-blur-xs lg:hidden"
      >
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active =
            pathname === tab.href || pathname.startsWith(`${tab.href}/`);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={cn(
                "flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-medium",
                active
                  ? "text-[var(--primary)]"
                  : "text-[var(--muted-foreground)]"
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </nav>

      <MentorDrawer open={mentorOpen} onClose={() => setMentorOpen(false)} />
    </div>
  );
}
