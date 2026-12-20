import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Rocket } from "lucide-react";
import { toast } from "sonner";
import {
  ChannelBadge,
  Empty,
  LoadState,
  PageHeader,
  Panel,
  PillarMixBar,
  StatusBadge,
  channelColor,
  channelLabel,
} from "@/components/app/bits";
import { GenProgress, PlanDialog, useGenerator, type PlanPreview } from "@/components/app/generate";
import { Button } from "@/components/ui/button";
import { planLaunchFn } from "@/lib/app.functions";
import { CHANNELS, CHANNEL_META, LAUNCH, WEEKLY_TARGETS } from "@/lib/brand";
import { useAppData, type Post } from "@/lib/queries";
import {
  DAY_MS,
  addIstMonths,
  fmtIST,
  istDayKey,
  istParts,
  istToDate,
  startOfIstDay,
  startOfIstMonth,
  startOfIstWeek,
} from "@/lib/time";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — Millet Mama Autopilot" },
      {
        name: "description",
        content:
          "Today's posts, approvals waiting, failed posts and channel status for Millet Mama.",
      },
      { property: "og:title", content: "Dashboard — Millet Mama Autopilot" },
      {
        property: "og:description",
        content:
          "Today's posts, approvals waiting, failed posts and channel status for Millet Mama.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

const LIVE = ["approved", "scheduled", "publishing", "published"];
const when = (p: Post) => (p.scheduled_at ? Date.parse(p.scheduled_at) : 0);
const STATE_LABEL: Record<string, string> = {
  connected: "Connected",
  token_invalid: "Token invalid",
  chat_not_found: "Chat not found",
  not_admin: "Bot not admin",
  not_configured: "Not connected",
  error: "Check failed",
};

function Dashboard() {
  const data = useAppData();
  const generator = useGenerator();
  const [plan, setPlan] = useState<PlanPreview | null>(null);
  const planLaunch = useServerFn(planLaunchFn);
  const launchPlan = useMutation({
    mutationFn: () => planLaunch(),
    onSuccess: (r) =>
      r.ok ? setPlan({ title: "Launch countdown plan", items: r.items }) : toast.error(r.error),
    onError: () => toast.error("Could not build the plan. Try again."),
  });

  const now = new Date();
  const todayKey = istDayKey(now);
  const weekStart = startOfIstWeek(now).getTime();
  const monthStart = startOfIstMonth(now).getTime();
  const monthEnd = addIstMonths(now, 1).getTime();
  const dated = data.posts.filter((p) => p.scheduled_at && p.status !== "draft");
  const today = dated
    .filter((p) => istDayKey(new Date(when(p))) === todayKey)
    .sort((a, b) => when(a) - when(b));
  const week = dated.filter((p) => when(p) >= weekStart && when(p) < weekStart + 7 * DAY_MS);
  const month = dated.filter((p) => when(p) >= monthStart && when(p) < monthEnd);
  const waiting = data.posts.filter((p) => p.status === "needs_review" || p.status === "blocked");
  const failed = data.posts.filter((p) => p.status === "failed");
  const upcoming = data.posts
    .filter((p) => p.status === "scheduled")
    .sort((a, b) => when(a) - when(b))
    .slice(0, 5);
  const weeksInMonth = (monthEnd - monthStart) / DAY_MS / 7;

  const targets = CHANNELS.map((channel) => {
    const perWeek = WEEKLY_TARGETS[channel] ?? data.slots[channel]?.length ?? 0;
    return {
      channel,
      perWeek,
      target: Math.max(1, Math.round(perWeek * weeksInMonth)),
      done: month.filter((p) => p.channel === channel && LIVE.includes(p.status)).length,
    };
  });

  const p = istParts(now);
  let launch = istToDate(p.y, LAUNCH.month, LAUNCH.day);
  if (launch.getTime() < startOfIstDay(now).getTime())
    launch = istToDate(p.y + 1, LAUNCH.month, LAUNCH.day);
  const daysToLaunch = Math.round((launch.getTime() - startOfIstDay(now).getTime()) / DAY_MS);

  const stat = (
    label: string,
    value: number,
    to: "/inbox" | "/results" | "/calendar",
    tone = "text-foreground",
  ) => (
    <Link
      to={to}
      className="rounded-3xl border border-border bg-card p-5 shadow-soft transition-colors hover:bg-accent/40"
    >
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={`mt-1 font-display text-4xl font-semibold ${tone}`}>{value}</p>
    </Link>
  );

  return (
    <>
      <PageHeader title="Dashboard" lead={`${fmtIST(now, "date")} · all times in IST`} />
      <LoadState loading={data.loading} error={data.error} />
      <GenProgress generator={generator} />

      <ul className="mb-5 flex flex-wrap gap-2" aria-label="Channel connections">
        {CHANNELS.map((channel) => {
          const row = data.channels.find((c) => c.channel === channel);
          const state = CHANNEL_META[channel].publishable
            ? (row?.state ?? "not_configured")
            : "soon";
          const tone =
            state === "connected"
              ? "bg-success/15 text-success"
              : state === "soon"
                ? "bg-muted text-muted-foreground"
                : "bg-destructive/15 text-destructive";
          return (
            <li key={channel}>
              <Link
                to="/settings"
                className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium ${tone}`}
              >
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: channelColor(channel) }}
                />
                {channelLabel(channel)}: {state === "soon" ? "Coming soon" : STATE_LABEL[state]}
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stat(
          "Waiting for approval",
          waiting.length,
          "/inbox",
          waiting.length > 0 ? "text-primary" : "text-foreground",
        )}
        {stat("Posts today", today.length, "/calendar")}
        {stat("Posts this week", week.length, "/calendar")}
        {stat(
          "Failed posts",
          failed.length,
          "/results",
          failed.length > 0 ? "text-destructive" : "text-foreground",
        )}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Panel
          title="Today and this week"
          action={
            <Link
              to="/calendar"
              className="inline-flex items-center gap-1 text-sm font-medium text-primary"
            >
              Calendar <ArrowRight className="size-4" />
            </Link>
          }
        >
          <table className="mb-4 w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="pb-2 font-medium">Channel</th>
                <th className="pb-2 font-medium">Today</th>
                <th className="pb-2 font-medium">This week</th>
              </tr>
            </thead>
            <tbody>
              {CHANNELS.map((channel) => (
                <tr key={channel} className="border-t border-border">
                  <td className="py-2">
                    <ChannelBadge channel={channel} />
                  </td>
                  <td className="py-2">{today.filter((x) => x.channel === channel).length}</td>
                  <td className="py-2">{week.filter((x) => x.channel === channel).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {today.length === 0 ? (
            <Empty>Nothing is planned for today.</Empty>
          ) : (
            <ul className="grid gap-2">
              {today.map((post) => (
                <li
                  key={post.id}
                  className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-background px-3 py-2 text-sm"
                >
                  <span className="text-xs font-medium text-muted-foreground">
                    {fmtIST(post.scheduled_at, "time")}
                  </span>
                  <span className="truncate">
                    {channelLabel(post.channel)} · {post.topic?.topic}
                  </span>
                  <StatusBadge status={post.status} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="This month against targets">
          <ul className="grid gap-3">
            {targets.map((t) => (
              <li key={t.channel}>
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">{channelLabel(t.channel)}</span>
                  <span className="text-muted-foreground">
                    {t.done} of {t.target}
                    <span className="hidden sm:inline">
                      {" "}
                      · {t.perWeek === 0.5 ? "1 per 2 weeks" : `${t.perWeek} per week`}
                    </span>
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, (t.done / t.target) * 100)}%`,
                      backgroundColor: channelColor(t.channel),
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            Counts approved, scheduled and published posts this month.
          </p>
        </Panel>

        <Panel title="Pillar mix this month">
          <PillarMixBar posts={month} pillars={data.pillars} />
        </Panel>

        <Panel title="Ragi Choco Cookies launch">
          <div className="flex items-center gap-4">
            <span className="grid size-16 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground">
              <Rocket className="size-7" />
            </span>
            <div>
              <p className="font-display text-3xl font-semibold">
                {daysToLaunch === 0 ? "Today" : `${daysToLaunch} days`}
              </p>
              <p className="text-sm text-muted-foreground">
                to launch on {fmtIST(launch, "date")}. Makar Sankranti is the day before.
              </p>
            </div>
          </div>
          <Button
            className="mt-4 rounded-full"
            disabled={launchPlan.isPending || generator.running}
            onClick={() => launchPlan.mutate()}
          >
            Create launch countdown plan
          </Button>
          <p className="mt-2 text-xs text-muted-foreground">
            Uses topics T24, T25 and T28, spaced so each channel gets one offer post per week.
          </p>
        </Panel>

        <Panel title="Going out next" className="lg:col-span-2">
          {upcoming.length === 0 ? (
            <Empty>
              No posts are scheduled yet. Approve drafts in the Inbox to fill this list.
            </Empty>
          ) : (
            <ul className="grid gap-2">
              {upcoming.map((post) => (
                <li
                  key={post.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-background px-3 py-2 text-sm"
                >
                  <span className="truncate">
                    <span className="font-medium">{channelLabel(post.channel)}</span> ·{" "}
                    {post.topic?.topic}
                  </span>
                  <span className="text-xs text-muted-foreground">{fmtIST(post.scheduled_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <PlanDialog plan={plan} onClose={() => setPlan(null)} generator={generator} />
    </>
  );
}
