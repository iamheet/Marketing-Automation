import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Empty, PageHeader, channelLabel } from "@/components/app/bits";
import { eventsQuery, useAppData } from "@/lib/queries";
import { fmtIST } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/activity")({
  head: () => ({
    meta: [
      { title: "Activity log — Millet Mama Autopilot" },
      { name: "description", content: "Every status change, publishing attempt and error for Millet Mama posts." },
      { property: "og:title", content: "Activity log — Millet Mama Autopilot" },
      { property: "og:description", content: "Every status change, publishing attempt and error for Millet Mama posts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ActivityPage,
});

function ActivityPage() {
  const data = useAppData();
  const events = useQuery({ ...eventsQuery, enabled: data.enabled });
  return (
    <>
      <PageHeader title="Activity log" lead="The latest 300 events, newest first." />
      {events.error && <p role="alert" className="text-sm text-destructive">Could not load the log. Refresh to try again.</p>}
      {events.data?.length === 0 ? <Empty>No activity yet.</Empty> : (
        <ul className="grid gap-2">
          {events.data?.map((e) => (
            <li key={e.id} className="rounded-2xl border border-border bg-card px-4 py-2.5 text-sm">
              <p className="text-xs text-muted-foreground">
                {fmtIST(e.at)} IST · {e.post ? `${channelLabel(e.post.channel)} · ${e.post.topic?.code ?? ""}` : ""}
              </p>
              <p><span className="font-semibold">{e.event.replace(/_/g, " ")}</span>{e.detail ? ` — ${e.detail}` : ""}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
