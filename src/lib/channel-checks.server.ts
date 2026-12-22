import {
  allAdapters,
  alertChatConfigured,
  discordBotConfigured,
  discordReactions,
  getAdapter,
} from "@/lib/channels.server";
import { createAlert, db } from "@/lib/db.server";

// Any of these means the channel cannot post right now. "error" (a one-off network blip, maybe
// Telegram/Discord being briefly down) is deliberately left out so a single flaky check never
// raises an alert on its own.
const BROKEN_STATES = new Set(["token_invalid", "chat_not_found", "not_admin"]);

export async function runChannelChecks() {
  const { data: before } = await db.from("channel_status").select("*");
  const channels = [];
  for (const adapter of allAdapters()) {
    const check = await adapter.check();
    const previous = before?.find((row) => row.channel === adapter.channel)?.state;
    await db.from("channel_status").upsert({
      channel: adapter.channel,
      state: check.state,
      detail: check.detail,
      checked_at: new Date().toISOString(),
    });
    const type = `channel:${adapter.channel}`;
    if (BROKEN_STATES.has(check.state) && check.state !== previous) {
      await createAlert(type, `${adapter.label} is disconnected: ${check.detail}`);
    }
    if (check.state === "connected") {
      await db.from("alerts").update({ resolved: true }).eq("type", type).eq("resolved", false);
    }
    channels.push({ channel: adapter.channel, ...check });
  }
  return {
    channels,
    alertChat: await alertChatConfigured(),
    discordBot: await discordBotConfigured(),
  };
}

export type SendTestResult = { ok: true; externalId: string } | { ok: false; error: string };

/**
 * Sends one clearly-labelled test message to prove a channel is really connected. Never writes a
 * post row, so it can never show up as scheduled content, in the calendar, or in results.
 */
export async function sendTestMessage(channel: string): Promise<SendTestResult> {
  const adapter = getAdapter(channel);
  if (!adapter) return { ok: false, error: "That channel is not available yet." };
  if (!(await adapter.isConfigured()))
    return {
      ok: false,
      error: `${adapter.label} is not connected yet. Add its keys in Secrets first.`,
    };
  const stamp = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date());
  const text = `[TEST] Millet Mama Autopilot connection check — sent ${stamp} IST. This is a test only, not scheduled content.`;
  const result = await adapter.publish({
    text,
    imageUrl: null,
    idempotencyKey: `test:${channel}:${Date.now()}`,
  });
  if (result.kind === "ok") return { ok: true, externalId: result.externalId };
  return { ok: false, error: result.reason };
}

/** Reads what the channels really expose: Discord reaction counts, when a bot token is added. */
export async function refreshMetrics() {
  if (!(await discordBotConfigured())) return { updated: 0 };
  const { data: posts } = await db
    .from("posts")
    .select("id, external_id")
    .eq("channel", "discord")
    .eq("status", "published")
    .not("external_id", "is", null)
    .order("published_at", { ascending: false })
    .limit(40);
  let updated = 0;
  for (const post of posts ?? []) {
    if (!post.external_id || post.external_id === "manual") continue;
    const reactions = await discordReactions(post.external_id);
    if (reactions === null) continue;
    await db
      .from("metrics")
      .upsert(
        { post_id: post.id, source: "discord", reactions, fetched_at: new Date().toISOString() },
        { onConflict: "post_id,source" },
      );
    updated++;
  }
  return { updated };
}
