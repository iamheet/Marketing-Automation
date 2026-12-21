import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, Panel } from "@/components/app/bits";

export const Route = createFileRoute("/_authenticated/build-log")({
  head: () => ({
    meta: [
      { title: "Build log — Millet Mama Autopilot" },
      {
        name: "description",
        content:
          "The decisions behind Millet Mama Autopilot: channels, scheduling, retries, approval, AI trust, cost and known limitations.",
      },
      { property: "og:title", content: "Build log — Millet Mama Autopilot" },
      {
        property: "og:description",
        content:
          "The decisions behind Millet Mama Autopilot: channels, scheduling, retries, approval, AI trust, cost and known limitations.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BuildLog,
});

const NOTES: readonly [string, readonly string[]][] = [
  [
    "Why Telegram and Discord",
    [
      "Both have official posting APIs that need no app review: a Telegram bot posts to a channel with the Bot API's sendMessage/sendPhoto, and a Discord webhook posts to a server channel with ?wait=true so the response includes the message id.",
    ],
  ],
  [
    "Instagram, LinkedIn and Email — what was tried, what blocked it",
    [
      "Not connected. Instagram's Content Publishing API needs a Business account linked to a Facebook Page and a Meta app that has been through app review for instagram_content_publish — that review cannot be finished inside this build. LinkedIn's Posts API needs an approved developer app with the w_member_social scope (and Community Management API access to post as the company page, not a person). Email needs a sending domain verified with a provider such as Resend and an actual subscriber list, neither of which exist yet.",
      'Until those are in place, all three show as "coming soon" in Settings and Dashboard, and generating content for them still writes a real, brand-checked draft — it is approved as a ready-to-copy text draft ("Mark as posted" in the Inbox) instead of being auto-published.',
    ],
  ],
  [
    "Scheduling, without a browser open",
    [
      'Approving or scheduling a post is just a database write (status "scheduled", a scheduled_at timestamp) — nothing else has to "start" for that to happen. A single always-on worker process polls for due posts every 60 seconds, independent of any browser tab or the app server itself, and claims and publishes them the same way every time.',
      "This replaced an earlier design (a separate durable background job per post, started on approval) once the app moved off Lovable Cloud's hosted workflow engine to a self-hosted box: one simple poll loop has fewer moving parts and fewer ways to fail silently than a job-per-post model, at the cost of a sub-minute delay most readers will never notice.",
    ],
  ],
  [
    "Retries, idempotency and no double posts",
    [
      "A post is claimed with a single conditional UPDATE (status scheduled → publishing, matched on id and the exact scheduled time), so two overlapping runs of the same job can never both win the claim; a second run sees zero rows updated and skips. The same check means a post that gets rescheduled, rejected or edited after its background job was started is simply never claimed by the stale job — it does nothing instead of publishing the version that no longer applies.",
      'Every post gets its own idempotency_key (a unique column, set at creation) that is handed to the channel adapter on every attempt, and the adapter never sends a second time once external_id is set on the row — a retry (or a person pressing "Retry now") that reaches a post with a saved message id just marks it published instead of sending again.',
      "Temporary problems (network errors, 429, 5xx) retry after 1, 5 and 15 minutes, 4 attempts at most, and a 429's retry_after (Telegram) or retry_after (Discord) stretches that wait if it is longer. A bad token, a missing channel, chat-not-found or a 400 fails immediately with no retry, in plain English, and raises an alert.",
      'A request can time out after it was already sent, so the channel may or may not have received it. Neither Telegram\'s Bot API nor a Discord webhook accepts an idempotency key or offers any way to look a message up by one, so this specific case cannot be verified or deduplicated in code. It is marked failed, not retried, and raised under its own alert type ("publish_ambiguous") instead of the usual failure alert, so a person checks the channel by eye before pressing "Retry now". This is the one case in this app where a double post is possible and cannot be ruled out by code.',
    ],
  ],
  [
    "The safety-net sweep",
    [
      'The same worker loop that publishes due posts also checks, every poll, for two things that should not exist if everything ran normally: a post still "scheduled" well past its time, and a post still "publishing" past its own claim deadline (something crashed mid-send before it could finish or schedule a retry). There is no separate job for this any more — folding it into the one loop removed an entire category of "which process is supposed to catch this" bugs.',
      'It recovers an overdue post through the exact same publishAttempt function and atomic claim a normal, on-time run uses — never by publishing it directly — so it can never skip the brand check or double-publish. It recovers a stuck post by the same rule "Retry now" already follows: a saved message id means it already went out, so it is marked published and never sent again; otherwise it is handed back to "scheduled" and counted as one more attempt, or marked failed if the attempt limit is already used up.',
      "A guard against the one real risk of merging this into a single loop — the same post being worked twice, by an overlapping tick or a second worker process started during a deploy — is a database-held advisory lock the whole poll runs under; only one tick, anywhere, is ever doing real work at a time.",
    ],
  ],
  [
    "Brand check: deterministic code, not the AI's judgement",
    [
      "src/lib/guardrail.ts is a fixed set of regular-expression and word-count rules with no AI call in it. It runs three times for the same text: when the AI writes a draft, again on every manual edit, and a third time inside the publish job right before the message is actually sent — so an edit made after approval, or a brand rule change, cannot slip a bad post through. A blocked post cannot be approved, scheduled, or auto-approved; the Inbox shows the exact flagged phrase and why. The Brand check tests page runs this same function against a bank of known-good and known-bad sample posts live, in the browser, so the rules can be inspected without reading code.",
    ],
  ],
  [
    "Auto-approve",
    [
      "Off by default per pillar. The founder can switch it on only for Millet 101 and Snack moments; even then, a draft is auto-scheduled only if the brand check passes cleanly (zero violations, not just zero blocks). Offers and launches and Founder journey can never be set to auto-approve — the server rejects the setting even if someone tries via the API directly.",
    ],
  ],
  [
    "Where the AI is trusted, and where it is not",
    [
      "Trusted with: picking words and structure inside the brand voice, and matching a topic to a product. Given no facts at all: it only has the exact product rows from the database (name, price, pack size, key facts) in its prompt, and is told explicitly never to invent a fact, number, ingredient, offer or discount.",
      "Never trusted with: deciding whether a post is safe to publish. That is the deterministic brand check's job, run after every AI draft, and the AI gets no special path around it. Never trusted with: scheduling, retries, claiming a post, or telling the channel adapters what to do — those are plain code with no model in the loop. Never trusted with: metrics — nothing about views, likes or clicks is estimated by AI; it is either read from the channel's own API (Discord reactions) or typed in by a person.",
    ],
  ],
  [
    "The AI model, and why it's swappable",
    [
      'Default: Claude Sonnet 5.5 (model id "claude-sonnet-5-5"), called directly against Anthropic\'s API. Picked for the same reason the brand check exists at all — this app writes copy for a real brand with hard rules (no health claims, no invented facts or prices, exact product names) — and Sonnet-class models are consistently more reliable at actually following a long, specific instruction list word-for-word rather than drifting back to generic marketing-speak after a few paragraphs. The cost difference between model tiers here is negligible either way (a few hundred rupees a month at this volume — see "Monthly running cost" below); correctness is the thing actually worth paying for.',
      'The provider is not hard-coded: AI_PROVIDER selects between "anthropic", "openai-compatible" (any backend that speaks the OpenAI chat-completions API — NVIDIA NIM at build.nvidia.com, OpenRouter, or a local one) and "gemini", with AI_BASE_URL, AI_MODEL and AI_API_KEY configuring whichever one is chosen. draftWithAI() itself never changes; only which of the three functions in ai-providers.server.ts it calls does.',
      'Because an arbitrary "openai-compatible" backend\'s actual support for structured output can\'t be assumed, this app never trusts any provider\'s schema-enforcement alone: the exact JSON schema is spelled out in the prompt text for every provider, the response is independently validated against that schema, and an invalid response gets exactly one retry with the validation error fed back to the model before the draft is given up on and the generic failure message is shown. A 429 from any provider gets one short backoff-and-retry before it is reported as "the AI writer is busy" rather than the generic failure.',
    ],
  ],
  [
    "Metrics",
    [
      "Telegram bots cannot read channel view counts and Discord webhooks do not report reactions, so the daily check job reads Discord message reactions through an optional bot token, and everything else (views, likes, clicks) is a manual number entered on the Results page. Nothing is faked or extrapolated; a number that was never entered just shows as empty.",
    ],
  ],
  [
    "Monthly running cost (estimate)",
    [
      "Telegram Bot API and Discord webhooks: free. Hosting (one small EC2 box running the database, the app and the worker, plus its disk, backups and a domain) comes to roughly ₹1,100–1,200/month — see docs/deploy-ec2.md for the full breakdown. AI drafting is the smallest line item, not the largest: at roughly 5-6 posts generated a day, a few hundred tokens of input and output per draft, spend on Claude Sonnet 5.5 comes to under ₹150/month. All in, comfortably under the ₹5,000/month budget this was built against, with real headroom for the box to grow before that budget is a constraint. The founder should still watch actual usage once real volume is known, since this is an estimate, not a bill.",
    ],
  ],
  [
    "Known limitations",
    [
      "Instagram, LinkedIn and Email cannot auto-publish yet — see above. Discord and Telegram give back only a message id, not reach or impressions, so most performance numbers are manual. The calendar's drag-to-reschedule keeps a post's time-of-day and only changes the date; it cannot itself fix a post that is now within the 1-minute-from-now rule or breaks the once-a-week offer limit — the server will reject that move and say why. Adding a teammate is self-service — anyone who signs up becomes an editor automatically (the very first signup ever, and only that one, becomes founder) — but there is no UI yet to change someone's role after the fact or remove an account; that is still a direct-database task. Metrics and channel checks depend on the Telegram and Discord keys being added as secrets first — until then, Settings correctly shows both channels as not connected rather than guessing.",
      'Not guaranteed, even with the safety-net sweep: a request that times out after it reached Telegram or Discord but before their response reached us. Nothing in either API lets this app prove, after the fact, whether that message went out — see "Retries, idempotency and no double posts" above. The sweep also cannot shorten recovery below the worker\'s own ~60-second poll interval, and a post can sit "publishing" for roughly a minute past a real crash before the sweep is even allowed to call it stuck, so that it never mistakes a healthy 1/5/15-minute retry wait for a crash.',
    ],
  ],
] as const;

function BuildLog() {
  return (
    <>
      <PageHeader
        title="Build log"
        lead="How this app works, why it was built this way, and what is still missing."
      />
      <div className="grid gap-4">
        {NOTES.map(([title, paragraphs]) => (
          <Panel key={title} title={title}>
            <div className="grid gap-2 text-sm leading-relaxed text-muted-foreground">
              {paragraphs.map((p) => (
                <p key={p.slice(0, 40)}>{p}</p>
              ))}
            </div>
          </Panel>
        ))}
      </div>
    </>
  );
}
