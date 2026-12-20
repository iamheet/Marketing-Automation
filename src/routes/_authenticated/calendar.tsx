import { createFileRoute } from "@tanstack/react-router";
import { ChannelBadge, Empty, LoadState, PageHeader, Panel, PillarMixBar, StatusBadge } from "@/components/app/bits";
import { KEY_DATES } from "@/lib/brand";
import { useAppData } from "@/lib/queries";
import { fmtIST, istDayKey, istParts } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/calendar")({
  head: () => ({
    meta: [
      { title: "Calendar — Millet Mama Autopilot" },
      { name: "description", content: "Upcoming and past Millet Mama posts by day, with the pillar mix against targets." },
      { property: "og:title", content: "Calendar — Millet Mama Autopilot" },
      { property: "og:description", content: "Upcoming and past Millet Mama posts by day, with the pillar mix against targets." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CalendarPage,
});

function CalendarPage() {
  const data = useAppData();
  const dated = data.posts.filter((p) => p.scheduled_at && p.status !== "draft").sort((a, b) => (a.scheduled_at ?? "").localeCompare(b.scheduled_at ?? ""));
  const days = [...new Set(dated.map((p) => istDayKey(new Date(p.scheduled_at ?? 0))))];
  const marker = (key: string) => {
    const p = istParts(new Date(`${key}T06:00:00Z`));
    return KEY_DATES.filter((d) => d.month === p.m && d.day === p.d).map((d) => d.label);
  };
  return (
    <>
      <PageHeader title="Calendar" lead="Posts by day, in IST. Change a post's time from the Inbox." />
      <LoadState loading={data.loading} error={data.error} />
      <Panel title="Pillar mix against targets" className="mb-5">
        <PillarMixBar posts={dated} pillars={data.pillars} />
      </Panel>
      {days.length === 0 && !data.loading ? (
        <Empty>Nothing is on the calendar yet.</Empty>
      ) : (
        <div className="grid gap-4">
          {days.map((day) => (
            <Panel key={day} title={fmtIST(`${day}T06:00:00Z`, "date")}>
              {marker(day).map((label) => (
                <p key={label} className="mb-2 rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">{label}</p>
              ))}
              <ul className="grid gap-2">
                {dated.filter((p) => istDayKey(new Date(p.scheduled_at ?? 0)) === day).map((post) => (
                  <li key={post.id} className="flex flex-wrap items-center gap-2 rounded-2xl bg-background px-3 py-2 text-sm">
                    <span className="text-xs text-muted-foreground">{fmtIST(post.scheduled_at, "time")}</span>
                    <ChannelBadge channel={post.channel} />
                    <span className="min-w-0 flex-1 truncate">{post.topic?.topic}</span>
                    <StatusBadge status={post.status} />
                  </li>
                ))}
              </ul>
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}
