import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, Panel } from "@/components/app/bits";

export const Route = createFileRoute("/_authenticated/build-log")({
  head: () => ({
    meta: [
      { title: "Build log — Millet Mama Autopilot" },
      { name: "description", content: "The decisions behind Millet Mama Autopilot: channels, scheduling, retries and auto-approve." },
      { property: "og:title", content: "Build log — Millet Mama Autopilot" },
      { property: "og:description", content: "The decisions behind Millet Mama Autopilot: channels, scheduling, retries and auto-approve." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BuildLog,
});

const NOTES = [
  ["Why Telegram and Discord", "Both have official posting APIs that need no app review: a Telegram bot posts to a channel, and a Discord webhook posts to a server channel."],
  ["Instagram, LinkedIn and Email", "Not connected. Instagram needs a Business account and Meta app review, LinkedIn needs an approved developer app, Email needs a verified sending domain. They work as text drafts you copy and mark as posted."],
  ["Scheduling", "Approving a post starts a server-side job for that post. It waits until the scheduled time and then publishes, with the browser closed. This only runs once the app is published."],
  ["Retries and no double posts", "Temporary problems retry after 1, 5 and 15 minutes, 4 attempts at most. A bad token or missing channel fails at once with an alert. A post is claimed in one step, and one with a saved message ID is never sent again."],
  ["Brand check", "A fixed set of rules in code runs on every draft, every edit and right before publishing. A failing post is blocked."],
  ["Auto-approve", "Off by default. The founder can switch it on for Millet 101 and Snack moments; only drafts with a clean check are scheduled without review. Offers and Founder journey always need a person."],
  ["Metrics", "Telegram bots cannot read channel views and Discord webhooks do not report reactions, so numbers are entered by hand. Nothing is estimated."],
] as const;

function BuildLog() {
  return (
    <>
      <PageHeader title="Build log" lead="How this app works and why." />
      <div className="grid gap-4">
        {NOTES.map(([title, text]) => (
          <Panel key={title} title={title}>
            <p className="text-sm leading-relaxed text-muted-foreground">{text}</p>
          </Panel>
        ))}
      </div>
    </>
  );
}
