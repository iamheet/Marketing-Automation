# Millet Mama Autopilot

Marketing operations for a 6-person millet-snack startup: plan topics, generate on-brand drafts, approve them, and have them publish themselves on schedule — even with the laptop closed.

## What it does

A small team (one founder, a few editors) works through a weekly content calendar instead of ad-hoc posting:

1. **Plan** — pick a topic from a content calendar built around five pillars (Millet 101, Snack moments, Offers and launches, Founder journey, and a recipe/tip pillar), spread across the week per channel.
2. **Generate** — one click asks the configured AI provider for a draft in Millet Mama's brand voice, in the right format for the channel.
3. **Check** — every draft runs through a deterministic brand guardrail before a human ever sees it: health claims, banned words, competitor names, wrong prices, and format rules are flagged inline, not just in a report.
4. **Approve** — an editor reviews, edits if needed, and schedules a time. High-risk posts (offers, founder stories, anything flagged) need the founder specifically.
5. **Publish** — a background worker publishes to Telegram and Discord at the scheduled time, retrying on transient failures, with no browser needing to be open.
6. **Report** — the Results page tracks what went out and when; Discord reaction counts are pulled in automatically when a bot token is configured.

## Screenshots

> _Add screenshots here before sharing this README._

| Dashboard | Calendar |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.png) | ![Calendar](docs/screenshots/calendar.png) |

| Approval Inbox | Results |
|---|---|
| ![Approval Inbox](docs/screenshots/inbox.png) | ![Results](docs/screenshots/results.png) |

## Features

- **Topic calendar** across 5 content pillars, with weekly per-channel targets and key dates (launches, festivals) marked.
- **AI drafting** in Millet Mama's brand voice, one draft per channel, grounded only in the real product list and prices — never invented facts.
- **Deterministic brand guardrail**, run on every generate, every edit, and again right before publish. It blocks, not just warns, on:
  - Health or medical claims (cure, treat, prevent, diabetes, weight-loss, immunity-boosting, etc.)
  - "Sugar-free" claims (the products use jaggery or cane sugar, never actually sugar-free)
  - Banned marketing words (guilt-free, superfood, miracle, detox, clean eating)
  - ALL-CAPS shouting, more than 2 emojis, more than 5 hashtags
  - Naming a competitor brand
  - Customer names, reviews, or testimonials used without permission
  - Prices that don't match the real product list
  - "Baked" used for a product that isn't actually baked
  - Channel-specific rules: Instagram word count and hashtag count, LinkedIn word count and first-person voice, email subject length, Telegram/Discord character limits
  - More than one offer post per channel per week
- **A "Brand check tests" page** (`/brand-check-tests`) that runs a fixed set of sample posts live through the same guardrail function the app uses, so you can see exactly what it blocks and what it lets through, without writing a real post.
- **Approval workflow** with founder/editor roles — only the founder can approve a high-risk post (an offer, a founder-story post, or anything the guardrail flagged). Anyone can edit a post up until it locks for publishing; editing sends it back for approval again.
- **Optional auto-approval** for specific low-risk pillars (toggled per pillar in Settings) — a draft that passes the guardrail clean on a low-risk pillar can schedule itself without a manual approval click.
- **Scheduled publishing with the browser closed** — a small always-on worker process does this, not the browser tab.
- **Automatic retries** on transient publish failures, with backoff, and a safety-net sweep that recovers any post whose scheduled run never fired or got stuck mid-publish.
- **Alerts** for anything that needs a human: a publish that failed for good, a channel that looks disconnected, a post whose outcome is ambiguous.
- **Per-channel connection checks**, once daily, and (for Discord, when a bot token is set) reaction-count metrics synced automatically on every worker tick (about once a minute).

## Architecture

```
 Browser (React / TanStack Start)
        │
        ▼
 Web app (Node, same container)  ──────┐
        │                              │
        ▼                              ▼
   Postgres                      AI provider (swappable)
  (topics, posts,                see "AI provider" below
   products, alerts,
   metrics, sessions)
        ▲
        │ polls every 60s
 Worker process (same image,
 different command) ──publishes──▶ Telegram Bot API
                       ──publishes──▶ Discord webhook
```

- **Web app**: TanStack Start (React, file-based routing, server functions), server-rendered, talks to Postgres directly — no separate API layer.
- **Worker**: a separate long-running process (same Docker image, `scripts/worker.ts` as its command) that polls every 60 seconds for due posts. It is the *only* thing that ever calls a channel's publish API — the web app never publishes directly from a request.
- **Database**: a single self-hosted Postgres instance, plain SQL migrations (no ORM migration magic), one Docker volume.
- **Channels**: Telegram (Bot API) and Discord (webhook) are live. See "Channels" below for Instagram/LinkedIn/email.
- **AI provider**: swappable via `AI_PROVIDER` — Anthropic, any OpenAI-compatible endpoint (NVIDIA NIM, OpenRouter), or Gemini. The deployed default is Claude Sonnet 5.5 via OpenRouter; NVIDIA Nemotron (via NIM) was used and tested during development — see "AI tools used" below for why the default changed.

### How publishing works with the browser closed

1. Approving a post just writes `status = scheduled` and a time to the database — nothing is "started" in the browser.
2. The worker polls every 60 seconds for rows that are due. When it finds one, it **atomically claims** it: a single conditional `UPDATE ... WHERE status = 'scheduled' AND scheduled_at = <this exact time>` moves it to `publishing`. If two workers (or a retry and a fresh poll) ever race for the same post, only one `UPDATE` can match — the loser simply does nothing. This is the real duplicate-send protection; there is no app-level idempotency key, because neither Telegram's Bot API nor a Discord webhook accepts one (see "Known limitations").
3. On a transient failure (timeout, rate limit, 5xx), the post retries up to 4 attempts total, waiting **1 minute, then 5, then 15** between attempts, before being marked failed and raised as an alert.
4. If the request to the channel timed out with no clear answer — the message may have already gone out — the post is marked failed (not silently retried, which could double-post) and raised as its own alert type, so a person checks the channel by eye before using "Retry now".
5. A safety-net sweep, run every worker tick, catches two situations that shouldn't normally happen: a post still `scheduled` more than 2 minutes past its time (the worker tick that should have caught it was somehow missed), and a post stuck `publishing` past its own claim deadline (the worker process died mid-attempt). Both are recovered through the exact same claim-and-publish path as a normal run — never by a separate "just mark it done" shortcut.

## Channels

| Channel | Status | Notes |
|---|---|---|
| Telegram | **Live** | Needs a bot from [@BotFather](https://t.me/BotFather) added as admin to your channel. |
| Discord | **Live** | Needs a webhook created in the server channel's Integrations settings. |
| Instagram | **Not integrated** | Publishing requires an Instagram Business account linked to a Facebook Page, a Meta app approved for the `instagram_content_publish` permission (Meta's app review process), and every post needs a publicly reachable image URL (Meta's API fetches the image from a URL — it does not accept a file upload). None of that is set up. Next step: register a Meta developer app, complete app review for that permission, and add image hosting (even a public S3 bucket) before wiring up the adapter the same way Telegram/Discord are wired. |
| LinkedIn | **Not integrated** | Publishing requires a LinkedIn developer app with the `w_member_social` permission (and separate Community Management API approval if posting to a company page, not a personal profile). That approval process hasn't been started. Next step: register the app, request the permission, and handle token refresh (LinkedIn access tokens expire and need a refresh flow, unlike Telegram/Discord's long-lived credentials) before adding the adapter. |
| Email | **Not integrated** | The guardrail and format rules exist (subject under 50 characters, one story/one product/one tip), but no sending integration is wired up yet. Next step: verify a sending domain with a provider (Resend is already used for notification email) and add a subscriber list before adding the adapter. |

## Run locally

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and Node.js 22+.
2. Clone the repo and install dependencies:
   ```sh
   git clone <this-repository-url>
   cd marketing-automation
   npm install
   ```
3. Start Postgres in Docker:
   ```sh
   npm run db:up
   ```
4. Copy `.env.example` to `.env.local` and fill in the values (see "Creating a Telegram bot and Discord webhook" below for the channel ones). **Keep real tokens in `.env.local` only — it's gitignored and must never be committed.**
5. Run migrations and seed sample data:
   ```sh
   npm run db:migrate
   npm run db:seed
   ```
6. Start the web app:
   ```sh
   npm run dev
   ```
   Open the printed localhost URL and sign up — the first account becomes founder.
7. In a second terminal, start the worker (this is what actually publishes scheduled posts):
   ```sh
   npm run worker
   ```

### Creating a Telegram bot and channel

1. Message [@BotFather](https://t.me/BotFather) on Telegram, send `/newbot`, and follow the prompts. BotFather gives you a bot token — put it in `.env.local` as `TELEGRAM_BOT_TOKEN`.
2. Create a Telegram channel (or use an existing one), then add the bot as an **admin** of that channel.
3. To find the channel's chat ID: post any message in the channel, then visit `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates` in a browser — the response includes a `chat.id` field (channel IDs are negative numbers like `-1001234567890`). Put it in `.env.local` as `TELEGRAM_CHAT_ID`.

### Creating a Discord webhook

1. In your Discord server, go to the target channel's settings → **Integrations** → **Webhooks** → **New Webhook**.
2. Copy the webhook URL and put it in `.env.local` as `DISCORD_WEBHOOK_URL`.
3. (Optional, for reaction-count metrics) Create a bot in the [Discord Developer Portal](https://discord.com/developers/applications), add it to the server, and put its token in `.env.local` as `DISCORD_BOT_TOKEN`.

On a deployed instance, the founder can add or replace any of these four values from **Settings
→ Channels → Edit keys** instead of editing `.env` on the server — a value saved there overrides
`.env` for that one key, and the key itself is never shown back in the browser once saved.

## How to test

- **The 10-minute scheduled post**: generate and approve a post, schedule it ~10 minutes out, then close the browser entirely. With the worker running (`npm run worker`), the post publishes on its own at the scheduled time — check the channel and the Activity page afterward.
- **The wrong-token failure case**: temporarily set `TELEGRAM_BOT_TOKEN` (or `DISCORD_WEBHOOK_URL`) to an invalid value, schedule a post to that channel, and confirm it fails with a clear error and an alert, without retrying forever (it stops after 4 attempts, backing off 1/5/15 minutes between them).
- **The blocked health claim**: on the `/brand-check-tests` page, or by typing a post body containing a word like "cures" or "weight-loss" in the editor, confirm the guardrail blocks it inline before you can approve it.
- **Automated tests**: `npm test` runs the full suite, including the deterministic guardrail rules (`src/test/guardrail.test.ts`), the publish-safety logic — atomic claim, stale-job skip, ambiguous-timeout handling, stuck-post recovery (`src/test/publish-safety.test.ts`), channel adapters, and routing.

## Security notes

- No secrets are committed to the repository. `.env`, `.env.local`, database backups and dumps are all gitignored. `.env.example` lists variable names only, with no real values.
- All database access, password hashing (Argon2id), session handling, and channel-publish calls happen server-side only — API keys and bot tokens never reach the browser.
- Authentication is email + password (Argon2id-hashed), with the first account ever created becoming **founder** automatically. Sign-up then closes, and the founder adds each **editor** from Settings. Only the founder can approve a high-risk post; any signed-in account can otherwise create, edit, and schedule posts.
- Session cookies are `httpOnly`, `sameSite=lax`, and secure by default (`COOKIE_SECURE` is an explicit flag for the one case — no HTTPS yet on a fresh deploy — where it needs to be off).

## Known limitations

- **Metrics are limited.** Telegram's Bot API exposes no view/reach data for channel posts at all. Discord only exposes reaction counts, and only when a bot token is configured — no view counts there either. There is no first-party analytics integration beyond what each platform's API actually offers.
- **Duplicate-send protection has one real gap.** The atomic database claim fully prevents this app from ever sending the same post twice *on its own*. But if a request to Telegram or Discord times out with no response, the message may or may not have actually gone out — neither API offers an idempotency key or a way to look a prior message up by one, so this specific case cannot be verified or deduplicated in code. It's marked failed (not retried) and raised as its own alert type instead, so a person checks the channel by eye.
- **Instagram, LinkedIn, and email are not integrated** — see "Channels" above for why and what the next step would be for each.
- **Backups**: a backup script (`npm run db:backup`, pg_dump) and S3 upload path exist, but a scheduled daily backup job has **not yet been verified running unattended** — set up and confirm a cron entry before relying on it in production.
- **HTTPS**: the current live deployment runs on plain HTTP; a reverse proxy (Caddy) for automatic HTTPS is built and ready but **not yet turned on**, since it needs a real domain name first.

## Tech stack

- **Frontend/app**: TanStack Start (React 19, file-based routing, server functions), Tailwind CSS v4, shadcn/ui, Radix primitives, TanStack Query, Zod.
- **Database**: Postgres, plain SQL migrations, the `postgres` npm driver.
- **Auth**: Argon2id password hashing (`@node-rs/argon2`), server-side sessions.
- **Testing**: Vitest.
- **Infra**: Docker Compose (app, worker, Postgres), deployed on a single EC2 instance.

## AI tools used

- **[Lovable](https://lovable.dev)** built the first prototype of this app (UI scaffolding, initial Supabase-backed data model).
- **NVIDIA Nemotron** (via NVIDIA NIM) was used and tested for in-app draft generation during development.
- **Claude** was used for code review, and for migrating the app off Lovable's hosted database, auth, and AI gateway onto self-hosted infrastructure — and is also the currently configured default AI provider for in-app drafts (via OpenRouter), swapped in after testing found Nemotron's reasoning-model latency and failure rate too inconsistent for this use case. The provider is swappable (`AI_PROVIDER` in `.env.example`) — Nemotron or any other OpenAI-compatible endpoint can be configured instead.
- Only test accounts and the sample data provided in `drizzle/seed.sql` were used throughout development and testing — no real customer or production business data.
