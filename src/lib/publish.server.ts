// The publishing engine: one attempt for one post. The background job calls it at the
// scheduled time and again after each backoff wait. A recurring sweep (src/lib/sweep.server.ts)
// calls it again for any post whose job never fired, using this same atomic claim.
import { BACKOFF_MINUTES, MAX_ATTEMPTS, composeText } from "@/lib/brand";
import { getAdapter } from "@/lib/channels.server";
import {
  asJson,
  blockReason,
  createAlert,
  db,
  loadPost,
  logEvent,
  runCheck,
} from "@/lib/db.server";

export type AttemptOutcome = {
  outcome: "published" | "retry" | "failed" | "blocked" | "skipped";
  retryInMs: number;
};
const done = (outcome: AttemptOutcome["outcome"]): AttemptOutcome => ({ outcome, retryInMs: 0 });

// While a post is "publishing", next_attempt_at always holds the time by which *something*
// should next happen to it — either a real retry, or (if nothing has moved it since) the point
// the sweep in sweep.server.ts treats it as stuck. A fresh claim gets this long before the sweep
// may touch it, which comfortably covers the brand check and one adapter call (20s timeout).
export const CLAIM_TIMEOUT_MS = 5 * 60_000;

async function fail(postId: string, label: string, reason: string, alertType = "publish_failed") {
  await db
    .from("posts")
    .update({ status: "failed", last_error: reason, next_attempt_at: null })
    .eq("id", postId);
  await logEvent(postId, "failed", reason);
  await createAlert(alertType, `${label} post failed: ${reason}`, postId);
  return done("failed");
}

export async function publishAttempt(postId: string, dueAt: number): Promise<AttemptOutcome> {
  const dueIso = new Date(dueAt).toISOString();
  const claimDeadline = new Date(Date.now() + CLAIM_TIMEOUT_MS).toISOString();

  // Claim the post so two runs can never take it: scheduled -> publishing in one statement.
  // Requiring the post's own scheduled_at to still equal this job's due time means a post that
  // was rescheduled, rejected or edited away from "scheduled" since this job was started is
  // simply not claimed — the stale job does nothing instead of publishing the wrong version.
  const first = await db
    .from("posts")
    .update({ status: "publishing", next_attempt_at: claimDeadline })
    .eq("id", postId)
    .eq("status", "scheduled")
    .eq("scheduled_at", dueIso)
    .lte("scheduled_at", new Date(Date.now() + 5000).toISOString())
    .select("id");
  if (first.error) throw new Error(first.error.message);
  if (first.data.length === 0) {
    // A retry re-claims the same way, on the same two conditions, and pushes the stuck-deadline
    // out again instead of clearing it — a pending retry is never mistaken for a stuck post.
    const retry = await db
      .from("posts")
      .update({ next_attempt_at: claimDeadline })
      .eq("id", postId)
      .eq("status", "publishing")
      .eq("scheduled_at", dueIso)
      .not("next_attempt_at", "is", null)
      .select("id");
    if (retry.error) throw new Error(retry.error.message);
    if (retry.data.length === 0) return done("skipped");
  } else {
    await logEvent(postId, "claimed", "Picked up for publishing.");
  }

  const post = await loadPost(postId);
  if (!post || !post.topic) return done("skipped");
  const adapter = getAdapter(post.channel);
  const label = adapter?.label ?? post.channel;

  // Never send twice: a saved message ID means it already went out.
  if (post.external_id) {
    await db
      .from("posts")
      .update({
        status: "published",
        published_at: post.published_at ?? new Date().toISOString(),
        next_attempt_at: null,
      })
      .eq("id", postId);
    await logEvent(postId, "published", "Already delivered earlier; not sent again.");
    return done("published");
  }

  // Brand check again, right before publishing.
  const check = await runCheck({
    id: post.id,
    channel: post.channel,
    body: post.body,
    subject: post.subject,
    hashtags: post.hashtags,
    pillar: post.topic.pillar,
    scheduledAt: post.scheduled_at,
  });
  if (!check.ok) {
    const reason = blockReason(check);
    await db
      .from("posts")
      .update({
        status: "blocked",
        guardrail: asJson(check),
        last_error: reason,
        risk_level: "high",
        next_attempt_at: null,
      })
      .eq("id", postId);
    await logEvent(postId, "blocked", `Stopped before publishing: ${reason}`);
    await createAlert(
      "blocked",
      `${label} post for ${post.topic.code} was stopped before publishing: ${reason}`,
      postId,
    );
    return done("blocked");
  }

  if (!adapter) return fail(postId, label, `${label} publishing is not connected yet.`);
  if (!adapter.isConfigured())
    return fail(postId, label, `${label} is not connected. Add its keys in Settings.`);

  const attempt = post.attempt_count + 1;
  await db.from("posts").update({ attempt_count: attempt }).eq("id", postId);
  await logEvent(postId, "attempt", `Attempt ${attempt} of ${MAX_ATTEMPTS}.`);

  const result = await adapter.publish({
    text: composeText(post.body, post.hashtags),
    imageUrl: post.image_url,
    idempotencyKey: post.idempotency_key,
  });

  if (result.kind === "ok") {
    await db
      .from("posts")
      .update({
        status: "published",
        published_at: new Date().toISOString(),
        external_id: result.externalId,
        last_error: null,
        next_attempt_at: null,
      })
      .eq("id", postId);
    await db.from("topics").update({ status: "published" }).eq("id", post.topic_id);
    await logEvent(postId, "published", `Delivered to ${label} (message ${result.externalId}).`);
    return done("published");
  }

  if (result.kind === "transient") {
    if (attempt >= MAX_ATTEMPTS) {
      return fail(postId, label, `${result.reason} Gave up after ${MAX_ATTEMPTS} attempts.`);
    }
    const backoffMs = (BACKOFF_MINUTES[attempt - 1] ?? 15) * 60_000;
    const retryInMs = Math.max(backoffMs, (result.retryAfterSec ?? 0) * 1000);
    await db
      .from("posts")
      .update({
        last_error: result.reason,
        next_attempt_at: new Date(Date.now() + retryInMs).toISOString(),
      })
      .eq("id", postId);
    await logEvent(
      postId,
      "retry_scheduled",
      `${result.reason} Trying again in ${Math.round(retryInMs / 60_000)} min.`,
    );
    return { outcome: "retry", retryInMs };
  }

  if (result.kind === "permanent" && result.tokenInvalid) {
    await db.from("channel_status").upsert({
      channel: post.channel,
      state: "token_invalid",
      detail: result.reason,
      checked_at: new Date().toISOString(),
    });
    return fail(postId, label, result.reason, `channel:${post.channel}`);
  }

  // "unknown": our own request timed out after the channel may already have received it. Neither
  // Telegram's Bot API nor a Discord webhook accepts an idempotency key or offers a way to look a
  // message up by one, so this cannot be verified or deduplicated in code — see the Build Log's
  // "Known limitations". It is marked failed, not retried, and raised as its own alert type so a
  // person checks the channel by eye before using "Retry now".
  if (result.kind === "unknown") {
    return fail(postId, label, result.reason, "publish_ambiguous");
  }
  return fail(postId, label, result.reason);
}
