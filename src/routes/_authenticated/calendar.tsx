import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  ChannelBadge,
  Empty,
  LoadState,
  PageHeader,
  Panel,
  PillarMixBar,
  StatusBadge,
  channelColor,
} from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { useAct } from "@/hooks/use-act";
import { reschedulePostFn } from "@/lib/app.functions";
import { KEY_DATES } from "@/lib/brand";
import { useAppData, type Post } from "@/lib/queries";
import {
  DAY_MS,
  fmtIST,
  istDayKey,
  istParts,
  istToDate,
  startOfIstMonth,
  startOfIstWeek,
} from "@/lib/time";

export const Route = createFileRoute("/_authenticated/calendar")({
  head: () => ({
    meta: [
      { title: "Calendar — Millet Mama Autopilot" },
      {
        name: "description",
        content: "Upcoming and past Millet Mama posts by day, with the pillar mix against targets.",
      },
      { property: "og:title", content: "Calendar — Millet Mama Autopilot" },
      {
        property: "og:description",
        content: "Upcoming and past Millet Mama posts by day, with the pillar mix against targets.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CalendarPage,
});

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
// Statuses a drag-and-drop move is allowed to touch; matches reschedulePost's own rules.
const MOVABLE = ["draft", "needs_review", "approved", "scheduled", "blocked"];
const when = (p: Post) => (p.scheduled_at ? Date.parse(p.scheduled_at) : 0);

function weekDays(anchor: Date): Date[] {
  const start = startOfIstWeek(anchor);
  return Array.from({ length: 7 }, (_, i) => new Date(start.getTime() + i * DAY_MS));
}
function monthGridDays(anchor: Date): Date[] {
  const start = startOfIstWeek(startOfIstMonth(anchor));
  return Array.from({ length: 42 }, (_, i) => new Date(start.getTime() + i * DAY_MS));
}

function CalendarPage() {
  const data = useAppData();
  const [view, setView] = useState<"month" | "week">("month");
  const [anchor, setAnchor] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState(() => istDayKey(new Date()));
  const move = useAct(useServerFn(reschedulePostFn), "Moved");

  const dated = data.posts.filter((p) => p.scheduled_at && p.status !== "draft");
  const byDay = (key: string) =>
    dated.filter((p) => istDayKey(new Date(when(p))) === key).sort((a, b) => when(a) - when(b));
  const marker = (key: string) => {
    const p = istParts(new Date(`${key}T06:00:00Z`));
    return KEY_DATES.filter((d) => d.month === p.m && d.day === p.d).map((d) => d.label);
  };

  const dropOnDay = (date: Date) => (e: React.DragEvent) => {
    e.preventDefault();
    const postId = e.dataTransfer.getData("text/plain");
    const post = dated.find((p) => p.id === postId);
    if (!post) return;
    const targetKey = istDayKey(date);
    if (targetKey === istDayKey(new Date(when(post)))) return;
    const orig = istParts(new Date(when(post)));
    const target = istParts(date);
    const scheduledAt = istToDate(target.y, target.m, target.d, orig.hh, orig.mm).toISOString();
    move.mutate({ postId: post.id, scheduledAt });
  };

  const dragProps = (post: Post) =>
    MOVABLE.includes(post.status)
      ? {
          draggable: true,
          onDragStart: (e: React.DragEvent) => e.dataTransfer.setData("text/plain", post.id),
        }
      : {};

  const postRow = (post: Post) => (
    <li
      key={post.id}
      {...dragProps(post)}
      className={`flex flex-wrap items-center gap-2 rounded-2xl bg-background px-3 py-2 text-sm ${MOVABLE.includes(post.status) ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      <span className="text-xs text-muted-foreground">{fmtIST(post.scheduled_at, "time")}</span>
      <ChannelBadge channel={post.channel} />
      <span className="min-w-0 flex-1 truncate">{post.topic?.topic}</span>
      <StatusBadge status={post.status} />
    </li>
  );

  const todayKey = istDayKey(new Date());
  const monthLabel = `${MONTH_NAMES[istParts(anchor).m - 1]} ${istParts(anchor).y}`;
  const weekRange = weekDays(anchor);
  const weekLabel = `${fmtIST(weekRange[0], "date")} – ${fmtIST(weekRange[6], "date")}`;

  const shiftAnchor = (dir: 1 | -1) =>
    setAnchor((a) =>
      view === "month"
        ? istToDate(istParts(a).y, istParts(a).m + dir, 1)
        : new Date(a.getTime() + dir * 7 * DAY_MS),
    );

  return (
    <>
      <PageHeader
        title="Calendar"
        lead="Posts by day, in IST. Drag a post onto another day to move it, or change its time from the Inbox."
      >
        <div className="flex items-center gap-1 rounded-full bg-secondary p-1">
          {(["month", "week"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={`rounded-full px-3 py-1 text-sm font-medium capitalize transition-colors ${view === v ? "bg-primary text-primary-foreground" : "text-secondary-foreground hover:bg-accent"}`}
            >
              {v}
            </button>
          ))}
        </div>
        <Button
          variant="outline"
          size="icon"
          className="rounded-full"
          aria-label="Previous"
          onClick={() => shiftAnchor(-1)}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <Button
          variant="outline"
          className="rounded-full"
          onClick={() => {
            setAnchor(new Date());
            setSelectedDay(todayKey);
          }}
        >
          Today
        </Button>
        <Button
          variant="outline"
          size="icon"
          className="rounded-full"
          aria-label="Next"
          onClick={() => shiftAnchor(1)}
        >
          <ChevronRight className="size-4" />
        </Button>
      </PageHeader>
      <LoadState loading={data.loading} error={data.error} />
      <Panel title="Pillar mix against targets" className="mb-5">
        <PillarMixBar posts={dated} pillars={data.pillars} />
      </Panel>

      {view === "month" ? (
        <>
          <p className="mb-3 font-display text-xl font-semibold">{monthLabel}</p>
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {WEEKDAY_LABELS.map((d) => (
              <p key={d} className="px-1 text-center text-xs font-medium text-muted-foreground">
                {d}
              </p>
            ))}
            {monthGridDays(anchor).map((date) => {
              const key = istDayKey(date);
              const inMonth = istParts(date).m === istParts(anchor).m;
              const posts = byDay(key);
              const labels = marker(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedDay(key)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={dropOnDay(date)}
                  className={`flex min-h-20 flex-col items-start gap-1 rounded-2xl border p-1.5 text-left transition-colors sm:min-h-24 sm:p-2 ${
                    selectedDay === key
                      ? "border-primary bg-primary/5"
                      : "border-border bg-card hover:bg-accent/30"
                  } ${inMonth ? "" : "opacity-40"}`}
                >
                  <span
                    className={`text-xs font-semibold ${key === todayKey ? "rounded-full bg-primary px-1.5 text-primary-foreground" : ""}`}
                  >
                    {istParts(date).d}
                  </span>
                  {labels.length > 0 && (
                    <span className="truncate text-[10px] font-medium text-accent-foreground">
                      {labels.join(" · ")}
                    </span>
                  )}
                  <div className="flex flex-wrap gap-0.5">
                    {posts.slice(0, 4).map((p) => (
                      <span
                        key={p.id}
                        title={p.topic?.topic}
                        className="size-1.5 rounded-full sm:size-2"
                        style={{ backgroundColor: channelColor(p.channel) }}
                      />
                    ))}
                    {posts.length > 4 && (
                      <span className="text-[10px] text-muted-foreground">+{posts.length - 4}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
          <Panel title={fmtIST(`${selectedDay}T06:00:00Z`, "date")} className="mt-5">
            {byDay(selectedDay).length === 0 ? (
              <Empty>Nothing is planned for this day.</Empty>
            ) : (
              <ul className="grid gap-2">{byDay(selectedDay).map(postRow)}</ul>
            )}
          </Panel>
        </>
      ) : (
        <>
          <p className="mb-3 font-display text-xl font-semibold">{weekLabel}</p>
          <div className="grid gap-3 lg:grid-cols-7">
            {weekRange.map((date) => {
              const key = istDayKey(date);
              const posts = byDay(key);
              const labels = marker(key);
              return (
                <div
                  key={key}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={dropOnDay(date)}
                  className={`rounded-3xl border p-3 ${key === todayKey ? "border-primary bg-primary/5" : "border-border bg-card"}`}
                >
                  <p className="text-xs font-semibold text-muted-foreground">
                    {WEEKDAY_LABELS[(istParts(date).dow + 6) % 7]} {istParts(date).d}
                  </p>
                  {labels.map((l) => (
                    <p
                      key={l}
                      className="mt-1 truncate rounded-full bg-accent px-2 py-0.5 text-[10px] font-medium text-accent-foreground"
                    >
                      {l}
                    </p>
                  ))}
                  {posts.length === 0 ? (
                    <p className="mt-2 text-xs text-muted-foreground">Nothing planned.</p>
                  ) : (
                    <ul className="mt-2 grid gap-1.5">
                      {posts.map((post) => (
                        <li
                          key={post.id}
                          {...dragProps(post)}
                          title={post.topic?.topic}
                          className={`rounded-xl bg-background px-2 py-1.5 text-xs ${MOVABLE.includes(post.status) ? "cursor-grab active:cursor-grabbing" : ""}`}
                        >
                          <p className="flex items-center gap-1 font-medium">
                            <span
                              className="size-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: channelColor(post.channel) }}
                            />
                            {fmtIST(post.scheduled_at, "time")}
                          </p>
                          <p className="truncate">{post.topic?.topic}</p>
                          <StatusBadge status={post.status} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
