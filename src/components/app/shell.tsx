import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertOctagon,
  BarChart3,
  BookOpen,
  CalendarClock,
  CalendarDays,
  Inbox,
  LayoutDashboard,
  Lightbulb,
  ScrollText,
  Send,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { AccountControls } from "@/components/app/account-controls";
import { useAppData } from "@/lib/queries";

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/inbox", label: "Inbox", icon: Inbox },
  // Same page as Inbox's "Approved" tab, surfaced as its own link: the quickest way to answer
  // "what's actually going out and when" without first picking a tab.
  { to: "/inbox", label: "Scheduled", icon: CalendarClock, search: { tab: "scheduled" } },
  { to: "/published", label: "Published", icon: Send },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/topics", label: "Topics", icon: Lightbulb },
  { to: "/results", label: "Results", icon: BarChart3 },
  { to: "/activity", label: "Activity", icon: ScrollText },
  { to: "/brand-check-tests", label: "Brand check tests", icon: ShieldCheck },
  { to: "/settings", label: "Settings", icon: Settings },
  { to: "/build-log", label: "Build log", icon: BookOpen },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const { posts, alerts } = useAppData();
  const waiting = posts.filter((p) => p.status === "needs_review" || p.status === "blocked").length;
  // Matches the Inbox "Approved" tab's own filter exactly — what's actually going to publish.
  const scheduledCount = posts.filter((p) =>
    ["scheduled", "publishing", "approved"].includes(p.status),
  ).length;
  const latest = alerts[0];

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="border-b border-border bg-sidebar lg:sticky lg:top-0 lg:h-screen lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between gap-3 px-4 pt-4 lg:block lg:px-5 lg:pt-6">
          <Link to="/dashboard" className="block">
            <span className="block font-display text-xl font-semibold leading-tight text-primary">
              Millet Mama
            </span>
            <span className="block text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Autopilot
            </span>
          </Link>
        </div>
        <nav
          aria-label="Main"
          className="flex gap-1 overflow-x-auto px-3 py-3 lg:mt-4 lg:flex-col lg:overflow-visible"
        >
          {NAV.map((item) => (
            <Link
              key={item.label}
              to={item.to}
              {...("search" in item ? { search: item.search } : {})}
              {...(item.to === "/inbox" ? { activeOptions: { includeSearch: true } } : {})}
              className="flex shrink-0 items-center gap-2 rounded-full px-3 py-2 text-sm font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent"
              activeProps={{ className: "bg-primary text-primary-foreground hover:bg-primary" }}
            >
              <item.icon className="size-4" />
              {item.label}
              {item.label === "Inbox" && waiting > 0 && (
                <span className="rounded-full bg-warning px-1.5 text-xs font-semibold text-warning-foreground">
                  {waiting}
                </span>
              )}
              {item.label === "Scheduled" && scheduledCount > 0 && (
                <span className="rounded-full bg-secondary px-1.5 text-xs font-semibold text-secondary-foreground">
                  {scheduledCount}
                </span>
              )}
            </Link>
          ))}
        </nav>
      </aside>

      <div className="min-w-0">
        {latest && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-destructive px-4 py-2.5 text-sm text-destructive-foreground sm:px-8"
          >
            <AlertOctagon className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">
              {alerts.length > 1 ? `${alerts.length} alerts. Latest: ` : ""}
              {latest.message}
            </span>
            <Link to="/results" className="font-semibold underline underline-offset-2">
              Open Results
            </Link>
          </div>
        )}
        <header className="flex items-center justify-end px-4 pt-4 sm:px-8">
          <AccountControls />
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 pt-4 pb-16 sm:px-8">{children}</main>
      </div>
    </div>
  );
}
