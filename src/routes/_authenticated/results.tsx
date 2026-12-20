import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChannelBadge, Empty, LoadState, PageHeader, Panel } from "@/components/app/bits";
import { MetricsForm } from "@/components/app/metrics-form";
import { PostEditor } from "@/components/app/post-editor";
import { metricsQuery, useAppData } from "@/lib/queries";
import { fmtIST } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/results")({
  head: () => ({
    meta: [
      { title: "Results — Millet Mama Autopilot" },
      { name: "description", content: "Published and failed Millet Mama posts, with the numbers you enter by hand." },
      { property: "og:title", content: "Results — Millet Mama Autopilot" },
      { property: "og:description", content: "Published and failed Millet Mama posts, with the numbers you enter by hand." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResultsPage,
});

function ResultsPage() {
  const data = useAppData();
  const metrics = useQuery({ ...metricsQuery, enabled: data.enabled });
  const failed = data.posts.filter((p) => p.status === "failed");
  const published = data.posts.filter((p) => p.status === "published").sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""));
  return (
    <>
      <PageHeader title="Results" lead="Telegram does not share views with bots and Discord webhooks do not report reactions, so enter numbers by hand." />
      <LoadState loading={data.loading} error={data.error} />
      <h2 className="mb-3 text-xl font-semibold">Failed</h2>
      {failed.length === 0 ? <Empty>No failed posts.</Empty> : (
        <div className="grid gap-4">
          {failed.map((post) => <PostEditor key={`${post.id}-${post.status}`} post={post} products={data.products} slots={data.slots} role={data.role} />)}
        </div>
      )}
      <h2 className="mt-8 mb-3 text-xl font-semibold">Published</h2>
      {published.length === 0 ? <Empty>Nothing has been published yet.</Empty> : (
        <div className="grid gap-4">
          {published.map((post) => (
            <Panel key={post.id}>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <ChannelBadge channel={post.channel} />
                {fmtIST(post.published_at)} IST · {post.topic?.pillar}
              </div>
              <p className="my-2 text-sm">{post.topic?.topic}</p>
              <MetricsForm key={metrics.data ? "ready" : "wait"} postId={post.id} manual={metrics.data?.find((m) => m.post_id === post.id && m.source === "manual")} />
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}
