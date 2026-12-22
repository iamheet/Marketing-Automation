import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChannelBadge, Empty, LoadState, PageHeader, Panel } from "@/components/app/bits";
import { MetricsForm } from "@/components/app/metrics-form";
import { PostEditor } from "@/components/app/post-editor";
import { metricsQuery, useAppData, type Metric, type Pillar, type Post } from "@/lib/queries";
import { fmtIST, sortableTime } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/results")({
  head: () => ({
    meta: [
      { title: "Results — Millet Mama Autopilot" },
      {
        name: "description",
        content:
          "Published and failed Millet Mama posts, top posts, pillar performance, and the numbers you enter by hand.",
      },
      { property: "og:title", content: "Results — Millet Mama Autopilot" },
      {
        property: "og:description",
        content:
          "Published and failed Millet Mama posts, top posts, pillar performance, and the numbers you enter by hand.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResultsPage,
});

/** Every number recorded for a post, from every source (manual entry plus whatever a channel reports). Nothing here is estimated. */
function engagement(postId: string, metrics: Metric[] | undefined): number {
  return (metrics ?? [])
    .filter((m) => m.post_id === postId)
    .reduce((sum, m) => sum + (m.views ?? 0) + (m.reactions ?? 0) + (m.clicks ?? 0), 0);
}

function TopPosts({ posts, metrics }: { posts: Post[]; metrics: Metric[] | undefined }) {
  const ranked = posts
    .map((post) => ({ post, score: engagement(post.id, metrics) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  return (
    <Panel title="Top posts" className="mb-8">
      {ranked.length === 0 ? (
        <Empty>
          No numbers entered yet. Add views, likes or clicks below to see your best posts here.
        </Empty>
      ) : (
        <ol className="grid gap-2">
          {ranked.map(({ post, score }, i) => (
            <li
              key={post.id}
              className="flex items-center gap-3 rounded-2xl bg-background px-3 py-2.5 text-sm"
            >
              <span className="w-5 shrink-0 text-center font-display text-base font-semibold text-primary">
                {i + 1}
              </span>
              <ChannelBadge channel={post.channel} />
              <span className="min-w-0 flex-1 truncate">
                {post.topic?.topic}{" "}
                <span className="text-xs text-muted-foreground">· {post.topic?.pillar}</span>
              </span>
              <span className="shrink-0 text-xs font-semibold text-muted-foreground">
                {score} total
              </span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function PillarPerformance({
  posts,
  pillars,
  metrics,
}: {
  posts: Post[];
  pillars: Pillar[];
  metrics: Metric[] | undefined;
}) {
  const rows = pillars.map((pillar) => {
    const theirs = posts.filter((p) => p.topic?.pillar === pillar.name);
    const total = theirs.reduce((sum, p) => sum + engagement(p.id, metrics), 0);
    return {
      pillar: pillar.name,
      published: theirs.length,
      total,
      avg: theirs.length === 0 ? 0 : Math.round(total / theirs.length),
    };
  });
  return (
    <Panel title="Pillar performance" className="mb-8">
      {posts.length === 0 ? (
        <Empty>Nothing has been published yet.</Empty>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="pb-2 font-medium">Pillar</th>
              <th className="pb-2 font-medium">Published</th>
              <th className="pb-2 font-medium">Total engagement</th>
              <th className="pb-2 font-medium">Average per post</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.pillar} className="border-t border-border">
                <td className="py-2 font-medium">{r.pillar}</td>
                <td className="py-2">{r.published}</td>
                <td className="py-2">{r.total}</td>
                <td className="py-2">{r.avg}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function ResultsPage() {
  const data = useAppData();
  const metrics = useQuery({ ...metricsQuery, enabled: data.enabled });
  const failed = data.posts.filter((p) => p.status === "failed");
  const published = data.posts
    .filter((p) => p.status === "published")
    // Descending (newest first), unlike sortableTime's ascending "missing sorts last" — so a
    // missing published_at is handled explicitly here rather than by that helper.
    .sort((a, b) => {
      if (!a.published_at) return 1;
      if (!b.published_at) return -1;
      return sortableTime(b.published_at) - sortableTime(a.published_at);
    });
  return (
    <>
      <PageHeader
        title="Results"
        lead="Telegram does not share view counts with bots, so enter those by hand. Discord reaction counts sync automatically (about once a minute) once a bot token is added in Env; everything else, enter by hand."
      />
      <LoadState loading={data.loading} error={data.error} />
      <h2 className="mb-3 text-xl font-semibold">Failed</h2>
      {failed.length === 0 ? (
        <Empty>No failed posts.</Empty>
      ) : (
        <div className="mb-8 grid gap-4">
          {failed.map((post) => (
            <PostEditor
              key={`${post.id}-${post.status}`}
              post={post}
              products={data.products}
              slots={data.slots}
              role={data.role}
            />
          ))}
        </div>
      )}
      <TopPosts posts={published} metrics={metrics.data} />
      <PillarPerformance posts={published} pillars={data.pillars} metrics={metrics.data} />
      <h2 className="mt-8 mb-3 text-xl font-semibold">Published</h2>
      {published.length === 0 ? (
        <Empty>Nothing has been published yet.</Empty>
      ) : (
        <div className="grid gap-4">
          {published.map((post) => {
            const synced = metrics.data?.find(
              (m) => m.post_id === post.id && m.source === post.channel,
            );
            return (
              <Panel key={post.id}>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <ChannelBadge channel={post.channel} />
                  {fmtIST(post.published_at)} IST · {post.topic?.pillar}
                </div>
                <p className="my-2 text-sm">{post.topic?.topic}</p>
                {synced && (
                  <p className="mb-2 text-xs text-muted-foreground">
                    Synced from Discord: {synced.reactions ?? 0} reaction
                    {synced.reactions === 1 ? "" : "s"} · last checked {fmtIST(synced.fetched_at)}{" "}
                    IST
                  </p>
                )}
                <MetricsForm
                  key={metrics.data ? "ready" : "wait"}
                  postId={post.id}
                  manual={metrics.data?.find((m) => m.post_id === post.id && m.source === "manual")}
                />
              </Panel>
            );
          })}
        </div>
      )}
    </>
  );
}
