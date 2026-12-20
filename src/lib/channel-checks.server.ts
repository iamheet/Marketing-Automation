import { allAdapters, alertChatConfigured, discordBotConfigured, discordReactions } from "@/lib/channels.server";
import { createAlert, db } from "@/lib/db.server";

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
    if (check.state === "token_invalid" && previous !== "token_invalid") {
      await createAlert(type, `${adapter.label} is disconnected: ${check.detail}`);
    }
    if (check.state === "connected") {
      await db.from("alerts").update({ resolved: true }).eq("type", type).eq("resolved", false);
    }
    channels.push({ channel: adapter.channel, ...check });
  }
  return { channels, alertChat: alertChatConfigured(), discordBot: discordBotConfigured() };
}

/** Reads what the channels really expose: Discord reaction counts, when a bot token is added. */
export async function refreshMetrics() {
  if (!discordBotConfigured()) return { updated: 0 };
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
      .upsert({ post_id: post.id, source: "discord", reactions, fetched_at: new Date().toISOString() }, { onConflict: "post_id,source" });
    updated++;
  }
  return { updated };
}
