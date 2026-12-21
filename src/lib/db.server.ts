import { pgAdmin as db } from "@/integrations/postgres/client.server";
import { OFFER_PILLAR, isChannel } from "@/lib/brand";
import { notifyFounder } from "@/lib/channels.server";
import { checkPost, type GuardResult } from "@/lib/guardrail";
import { DAY_MS, startOfIstWeek } from "@/lib/time";
import type { Json, PostRow } from "@/lib/types";

export { db };
export type { Json, PostRow };
export type PostFull = PostRow & { topic: { code: string; topic: string; pillar: string } | null };
export const asJson = (value: unknown) => value as NonNullable<Json>;

export async function loadPost(id: string): Promise<PostFull | null> {
  const { data, error } = await db
    .from("posts")
    .select("*, topic:topics(code, topic, pillar)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as PostFull | null;
}

export async function logEvent(postId: string, event: string, detail?: string | null) {
  const { error } = await db
    .from("post_events")
    .insert({ post_id: postId, event, detail: detail ?? null });
  if (error) console.error("Could not write post event", error.message);
}

export async function createAlert(type: string, message: string, postId?: string | null) {
  const { error } = await db.from("alerts").insert({ type, message, post_id: postId ?? null });
  if (error) console.error("Could not create alert", error.message);
  await notifyFounder(`Millet Mama Autopilot alert\n${message}`);
}

/** Other offer posts already approved for the same channel in the same IST week. */
export async function offerCount(
  postId: string | null,
  channel: string,
  pillar: string,
  scheduledAt: string | null,
) {
  if (pillar !== OFFER_PILLAR || !scheduledAt) return 0;
  const weekStart = startOfIstWeek(new Date(scheduledAt));
  let query = db
    .from("posts")
    .select("id, topics!inner(pillar)")
    .eq("channel", channel)
    .in("status", ["approved", "scheduled", "publishing", "published"])
    .gte("scheduled_at", weekStart.toISOString())
    .lt("scheduled_at", new Date(weekStart.getTime() + 7 * DAY_MS).toISOString())
    .eq("topics.pillar", OFFER_PILLAR);
  if (postId) query = query.neq("id", postId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data.length;
}

export async function loadProducts() {
  const { data, error } = await db.from("products").select("*").order("sku");
  if (error) throw new Error(error.message);
  return data;
}

type CheckInput = {
  id: string | null;
  channel: string;
  body: string;
  subject: string | null;
  hashtags: string[];
  pillar: string;
  scheduledAt: string | null;
};
export async function runCheck(input: CheckInput): Promise<GuardResult> {
  if (!isChannel(input.channel)) {
    return {
      ok: false,
      violations: [
        { rule: "channel", severity: "block", message: "Unknown channel.", field: "body" },
      ],
    };
  }
  const [products, offers] = await Promise.all([
    loadProducts(),
    offerCount(input.id, input.channel, input.pillar, input.scheduledAt),
  ]);
  return checkPost({
    channel: input.channel,
    body: input.body,
    subject: input.subject,
    hashtags: input.hashtags,
    pillar: input.pillar,
    products,
    offerPostsSameWeek: offers,
  });
}

export const blockReason = (result: GuardResult) =>
  [...new Set(result.violations.filter((x) => x.severity === "block").map((x) => x.message))].join(
    " ",
  );
