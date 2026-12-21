import { Link, createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { Empty, LoadState, PageHeader } from "@/components/app/bits";
import { PostEditor } from "@/components/app/post-editor";
import { useAppData, type Post } from "@/lib/queries";
import { sortableTime } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/inbox")({
  validateSearch: z.object({ tab: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Approval Inbox — Millet Mama Autopilot" },
      { name: "description", content: "Review AI drafts, see the brand check, edit, approve and schedule Millet Mama posts." },
      { property: "og:title", content: "Approval Inbox — Millet Mama Autopilot" },
      { property: "og:description", content: "Review AI drafts, see the brand check, edit, approve and schedule Millet Mama posts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: InboxPage,
});

const TABS = [
  { id: "review", label: "To review", statuses: ["needs_review", "blocked"], empty: "Nothing is waiting for you. Generate drafts from Topics." },
  { id: "scheduled", label: "Approved", statuses: ["scheduled", "publishing", "approved"], empty: "No approved posts are waiting to go out." },
  { id: "drafts", label: "Drafts", statuses: ["draft"], empty: "No rejected or parked drafts." },
  { id: "failed", label: "Failed", statuses: ["failed"], empty: "No failed posts." },
] as const;

function InboxPage() {
  const data = useAppData();
  const { tab } = Route.useSearch();
  const active = TABS.find((t) => t.id === tab) ?? TABS[0];
  const inTab = (statuses: readonly string[]) => data.posts.filter((p) => statuses.includes(p.status));
  const order = (a: Post, b: Post) => sortableTime(a.scheduled_at) - sortableTime(b.scheduled_at);
  const shown = inTab(active.statuses).sort(order);

  return (
    <>
      <PageHeader title="Approval Inbox" lead="Edit, check, then approve. Nothing goes out without passing the brand check." />
      <LoadState loading={data.loading} error={data.error} />
      <div className="mb-5 flex gap-2 overflow-x-auto">
        {TABS.map((t) => (
          <Link
            key={t.id}
            to="/inbox"
            search={{ tab: t.id }}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${active.id === t.id ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground hover:bg-accent"}`}
          >
            {t.label} ({inTab(t.statuses).length})
          </Link>
        ))}
      </div>
      {shown.length === 0 && !data.loading ? (
        <Empty>{active.empty}</Empty>
      ) : (
        <div className="grid gap-4">
          {shown.map((post) => (
            <PostEditor key={`${post.id}-${post.status}-${post.body.length}-${post.scheduled_at}`} post={post} products={data.products} slots={data.slots} role={data.role} />
          ))}
        </div>
      )}
    </>
  );
}
