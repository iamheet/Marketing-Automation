import { createFileRoute } from "@tanstack/react-router";
import { Empty, LoadState, PageHeader } from "@/components/app/bits";
import { PostEditor } from "@/components/app/post-editor";
import { useAppData } from "@/lib/queries";
import { sortableTime } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/published")({
  head: () => ({
    meta: [
      { title: "Published — Millet Mama Autopilot" },
      {
        name: "description",
        content: "What has actually gone out, to which channel, and at what time.",
      },
      { property: "og:title", content: "Published — Millet Mama Autopilot" },
      {
        property: "og:description",
        content: "What has actually gone out, to which channel, and at what time.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PublishedPage,
});

function PublishedPage() {
  const data = useAppData();
  // Descending (newest first); a missing published_at is handled explicitly rather than by
  // sortableTime's ascending "missing sorts last" convention — same pattern as Results.
  const published = data.posts
    .filter((p) => p.status === "published")
    .sort((a, b) => {
      if (!a.published_at) return 1;
      if (!b.published_at) return -1;
      return sortableTime(b.published_at) - sortableTime(a.published_at);
    });

  return (
    <>
      <PageHeader
        title="Published"
        lead="Every post that has actually gone out, by channel and time."
      />
      <LoadState loading={data.loading} error={data.error} />
      {published.length === 0 ? (
        <Empty>Nothing has been published yet.</Empty>
      ) : (
        <div className="grid gap-4">
          {published.map((post) => (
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
    </>
  );
}
