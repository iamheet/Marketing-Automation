// Everything that changes data. Each action re-checks the brand rules and the person's role.
import { startRun } from "@lovable.dev/workflows-sdk";
import { CHANNEL_META, LAUNCH, LOW_RISK_PILLARS, OFFER_PILLAR, isChannel, type Channel } from "@/lib/brand";
import { asJson, blockReason, db, loadPost, loadProducts, logEvent, offerCount, runCheck, type PostFull } from "@/lib/db.server";
import { aiErrorMessage, draftWithAI } from "@/lib/generate.server";
import { riskLevel, type GuardResult } from "@/lib/guardrail";
import { DAY_MS, istParts, istToDate, nextSlot, parseSlots, startOfIstDay, startOfIstMonth, startOfIstWeek, addIstMonths, type Slot } from "@/lib/time";
import { publishPost } from "@/lib/workflows/publish-post";

export type Actor = { userId: string; name: string; role: "founder" | "editor" };
export type Result<T = unknown> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const LOCKED = ["publishing", "published"];
const COUNTED = ["needs_review", "approved", "scheduled", "publishing", "published"] as const;

async function startPublishRun(postId: string, scheduledAt: string): Promise<string | null> {
  const dueAt = Date.parse(scheduledAt);
  try {
    await startRun(publishPost, { postId, dueAt }, { idempotencyKey: `pub:${postId}:${Math.floor(dueAt / 1000)}` });
    return null;
  } catch (error) {
    console.error("Could not start the publishing job", error);
    const name = error instanceof Error ? error.name : "";
    if (name === "WorkflowNotPublishedError") return "Publish the app once so background posting can start, then schedule again.";
    if (name === "PreviewBuildingError") return "The preview is still updating. Try again in a moment.";
    return "The background job could not be started. Try again in a moment.";
  }
}

async function getSlots(): Promise<Record<string, Slot[]>> {
  const { data } = await db.from("app_settings").select("slots").eq("id", 1).maybeSingle();
  return parseSlots(data?.slots);
}
async function takenTimes(channel: string): Promise<number[]> {
  const { data } = await db
    .from("posts")
    .select("scheduled_at")
    .eq("channel", channel)
    .not("status", "in", "(draft,blocked,failed)")
    .gte("scheduled_at", new Date().toISOString());
  return (data ?? []).flatMap((p) => (p.scheduled_at ? [Date.parse(p.scheduled_at)] : []));
}

export async function addTopic(input: { pillar: string; topic: string }): Promise<Result<{ id: string; code: string }>> {
  const { data: codes } = await db.from("topics").select("code");
  const max = Math.max(0, ...(codes ?? []).map((c) => Number(c.code.replace(/\D/g, "")) || 0));
  const code = `T${String(max + 1).padStart(2, "0")}`;
  const { data, error } = await db.from("topics").insert({ code, pillar: input.pillar, topic: input.topic.trim() }).select("id, code").single();
  if (error) return fail("Could not add the topic. Check the pillar and try again.");
  return { ok: true, id: data.id, code: data.code };
}

export async function generatePost(
  actor: Actor,
  input: { topicId: string; channel: string; scheduledAt?: string | undefined; postId?: string | undefined },
): Promise<Result<{ postId: string; status: string }>> {
  if (!isChannel(input.channel)) return fail("Unknown channel.");
  const channel: Channel = input.channel;
  const { data: topic } = await db.from("topics").select("*").eq("id", input.topicId).maybeSingle();
  if (!topic) return fail("Topic not found.");
  const existing = input.postId ? await loadPost(input.postId) : null;
  if (input.postId && !existing) return fail("Post not found.");
  if (existing && LOCKED.includes(existing.status)) return fail("This post is already going out or published.");

  const [products, { data: pillar }, slots, taken] = await Promise.all([
    loadProducts(),
    db.from("pillars").select("*").eq("name", topic.pillar).maybeSingle(),
    getSlots(),
    takenTimes(channel),
  ]);
  const scheduledAt =
    input.scheduledAt ?? existing?.scheduled_at ?? nextSlot(slots[channel] ?? [], new Date(), taken).toISOString();

  const base = { channel, topic: topic.topic, pillar: topic.pillar, pillarDescription: pillar?.description ?? "", products };
  const check = (d: { body: string; subject: string; hashtags: string[] }) =>
    runCheck({ id: existing?.id ?? null, channel, body: d.body, subject: d.subject || null, hashtags: d.hashtags, pillar: topic.pillar, scheduledAt });

  let draft;
  let result: GuardResult;
  try {
    draft = await draftWithAI(base);
    result = await check(draft);
    if (!result.ok && !result.violations.every((x) => x.rule === "offer_limit" || x.severity === "warn")) {
      // One more try, telling the writer exactly what the brand check rejected.
      const second = await draftWithAI({ ...base, feedback: blockReason(result) });
      const secondResult = await check(second);
      if (secondResult.ok || secondResult.violations.length < result.violations.length) {
        draft = second;
        result = secondResult;
      }
    }
  } catch (error) {
    return fail(aiErrorMessage(error));
  }

  const risk = riskLevel(topic.pillar, result);
  const publishable = CHANNEL_META[channel].publishable;
  const auto = result.ok && risk === "low" && publishable && pillar?.auto_approve === true && LOW_RISK_PILLARS.includes(topic.pillar);
  let status: "blocked" | "needs_review" | "scheduled" = !result.ok ? "blocked" : auto ? "scheduled" : "needs_review";

  const row = {
    topic_id: topic.id,
    channel,
    body: draft.body,
    subject: draft.subject || null,
    hashtags: draft.hashtags,
    status,
    risk_level: risk,
    guardrail: asJson(result),
    scheduled_at: scheduledAt,
    approved_by: null,
    approved_by_name: auto ? "Auto-approve" : null,
    approved_at: auto ? new Date().toISOString() : null,
    attempt_count: 0,
    next_attempt_at: null,
    last_error: result.ok ? null : blockReason(result),
  };
  const saved = existing
    ? await db.from("posts").update(row).eq("id", existing.id).select("id").single()
    : await db.from("posts").insert({ ...row, created_by: actor.userId }).select("id").single();
  if (saved.error) return fail("Could not save the draft.");
  const postId = saved.data.id;
  await logEvent(postId, existing ? "regenerated" : "generated", `AI draft for ${CHANNEL_META[channel].label} by ${actor.name}.`);
  if (!result.ok) await logEvent(postId, "blocked", blockReason(result));
  if (topic.status === "new") await db.from("topics").update({ status: "drafted" }).eq("id", topic.id);

  if (auto) {
    const problem = await startPublishRun(postId, scheduledAt);
    if (problem) {
      status = "needs_review";
      await db.from("posts").update({ status, approved_by_name: null, approved_at: null }).eq("id", postId);
      await logEvent(postId, "auto_approve_skipped", problem);
    } else {
      await logEvent(postId, "auto_approved", `Low-risk pillar with a clean check. Scheduled for ${scheduledAt}.`);
    }
  }
  return { ok: true, postId, status };
}

export async function savePost(
  actor: Actor,
  input: { postId: string; body: string; subject?: string | undefined; hashtags: string[]; imageUrl?: string | undefined },
): Promise<Result<{ status: string; guardrail: GuardResult }>> {
  const post = await loadPost(input.postId);
  if (!post || !post.topic) return fail("Post not found.");
  if (LOCKED.includes(post.status)) return fail("This post is already going out or published.");
  const hashtags = input.hashtags.map((h) => h.replace(/^#+/, "").trim()).filter(Boolean);
  const subject = input.subject?.trim() || null;
  const result = await runCheck({ id: post.id, channel: post.channel, body: input.body, subject, hashtags, pillar: post.topic.pillar, scheduledAt: post.scheduled_at });
  // Edited text always goes back to review: an approval covers the exact text that was approved.
  const status = !result.ok ? "blocked" : post.status === "draft" ? "draft" : "needs_review";
  const { error } = await db
    .from("posts")
    .update({
      body: input.body,
      subject,
      hashtags,
      image_url: input.imageUrl?.trim() || null,
      status,
      guardrail: asJson(result),
      risk_level: riskLevel(post.topic.pillar, result),
      last_error: result.ok ? null : blockReason(result),
      approved_by: null,
      approved_by_name: null,
      approved_at: null,
    })
    .eq("id", post.id)
    .not("status", "in", "(publishing,published)");
  if (error) return fail("Could not save the post.");
  await logEvent(post.id, "edited", `Edited by ${actor.name}.${post.status === "scheduled" ? " It was scheduled, so it needs approval again." : ""}`);
  if (!result.ok) await logEvent(post.id, "blocked", blockReason(result));
  return { ok: true, status, guardrail: result };
}

function canApprove(actor: Actor, post: PostFull): string | null {
  if (actor.role === "founder") return null;
  if (post.risk_level === "high") return "Only the founder can approve high-risk posts (offers, founder stories or anything flagged).";
  return null;
}

export async function approvePost(actor: Actor, input: { postId: string; scheduledAt: string }): Promise<Result<{ status: string }>> {
  const post = await loadPost(input.postId);
  if (!post || !post.topic || !isChannel(post.channel)) return fail("Post not found.");
  if (!["needs_review", "draft", "approved", "scheduled"].includes(post.status)) {
    return fail(post.status === "blocked" ? "This post is blocked. Fix the flagged text first." : "This post cannot be approved in its current state.");
  }
  const denied = canApprove(actor, post);
  if (denied) return fail(denied);
  const when = Date.parse(input.scheduledAt);
  if (Number.isNaN(when)) return fail("Pick a date and time.");
  const publishable = CHANNEL_META[post.channel].publishable;
  if (publishable && when < Date.now() + 30_000) return fail("Pick a time at least a minute from now.");
  const scheduledAt = new Date(when).toISOString();

  const result = await runCheck({ id: post.id, channel: post.channel, body: post.body, subject: post.subject, hashtags: post.hashtags, pillar: post.topic.pillar, scheduledAt });
  if (!result.ok) {
    const reason = blockReason(result);
    const offerOnly = result.violations.filter((x) => x.severity === "block").every((x) => x.rule === "offer_limit");
    if (!offerOnly) {
      await db.from("posts").update({ status: "blocked", guardrail: asJson(result), last_error: reason, risk_level: "high" }).eq("id", post.id);
      await logEvent(post.id, "blocked", reason);
    }
    return fail(reason);
  }

  const status = publishable ? "scheduled" : "approved";
  const { error } = await db
    .from("posts")
    .update({
      status,
      scheduled_at: scheduledAt,
      guardrail: asJson(result),
      approved_by: actor.userId,
      approved_by_name: actor.name,
      approved_at: new Date().toISOString(),
      attempt_count: 0,
      next_attempt_at: null,
      last_error: null,
    })
    .eq("id", post.id)
    .not("status", "in", "(publishing,published)");
  if (error) return fail("Could not approve the post.");
  await logEvent(post.id, "approved", `Approved by ${actor.name}${publishable ? `, scheduled for ${scheduledAt}` : " as a ready-to-post draft"}.`);

  if (publishable) {
    const problem = await startPublishRun(post.id, scheduledAt);
    if (problem) {
      await db.from("posts").update({ status: "needs_review" }).eq("id", post.id).eq("status", "scheduled");
      await logEvent(post.id, "schedule_failed", problem);
      return fail(problem);
    }
  }
  return { ok: true, status };
}

export async function rejectPost(actor: Actor, input: { postId: string }): Promise<Result> {
  const { data, error } = await db
    .from("posts")
    .update({ status: "draft", approved_by: null, approved_by_name: null, approved_at: null })
    .eq("id", input.postId)
    .not("status", "in", "(publishing,published)")
    .select("id");
  if (error || data.length === 0) return fail("This post cannot be rejected any more.");
  await logEvent(input.postId, "rejected", `Sent back to drafts by ${actor.name}.`);
  return { ok: true };
}

export async function reschedulePost(actor: Actor, input: { postId: string; scheduledAt: string }): Promise<Result> {
  const post = await loadPost(input.postId);
  if (!post || !post.topic) return fail("Post not found.");
  if (LOCKED.includes(post.status) || post.status === "failed") return fail("This post can no longer be moved.");
  const when = Date.parse(input.scheduledAt);
  if (Number.isNaN(when)) return fail("Pick a date and time.");
  const scheduledAt = new Date(when).toISOString();
  if (post.status === "scheduled") {
    if (when < Date.now() + 30_000) return fail("Pick a time at least a minute from now.");
    const offers = await offerCount(post.id, post.channel, post.topic.pillar, scheduledAt);
    if (offers >= 1) return fail("That week already has an offer post on this channel. The limit is 1 per week.");
  }
  const { data, error } = await db.from("posts").update({ scheduled_at: scheduledAt }).eq("id", post.id).eq("status", post.status).select("id");
  if (error || data.length === 0) return fail("Could not move the post.");
  await logEvent(post.id, "rescheduled", `Moved to ${scheduledAt} by ${actor.name}.`);
  if (post.status === "scheduled") {
    const problem = await startPublishRun(post.id, scheduledAt);
    if (problem) {
      await db.from("posts").update({ status: "needs_review" }).eq("id", post.id).eq("status", "scheduled");
      await logEvent(post.id, "schedule_failed", problem);
      return fail(problem);
    }
  }
  return { ok: true };
}

export async function retryPost(actor: Actor, input: { postId: string }): Promise<Result> {
  const post = await loadPost(input.postId);
  if (!post) return fail("Post not found.");
  const stalled = post.status === "publishing" && post.scheduled_at !== null && Date.now() - Date.parse(post.scheduled_at) > 45 * 60_000;
  if (post.status !== "failed" && !stalled) return fail("Only failed posts can be retried.");
  if (post.external_id) {
    await db.from("posts").update({ status: "published", published_at: post.published_at ?? new Date().toISOString() }).eq("id", post.id);
    await logEvent(post.id, "published", "Already delivered earlier; not sent again.");
    return { ok: true };
  }
  const scheduledAt = new Date(Math.ceil(Date.now() / 1000) * 1000).toISOString();
  const { data, error } = await db
    .from("posts")
    .update({ status: "scheduled", scheduled_at: scheduledAt, attempt_count: 0, next_attempt_at: null, last_error: null })
    .eq("id", post.id)
    .eq("status", post.status)
    .is("external_id", null)
    .select("id");
  if (error || data.length === 0) return fail("Could not retry the post.");
  await db.from("alerts").update({ resolved: true }).eq("post_id", post.id).eq("resolved", false);
  await logEvent(post.id, "retry_requested", `Retry now pressed by ${actor.name}.`);
  const problem = await startPublishRun(post.id, scheduledAt);
  if (problem) {
    await db.from("posts").update({ status: "failed", last_error: problem }).eq("id", post.id).eq("status", "scheduled");
    return fail(problem);
  }
  return { ok: true };
}

export async function markPosted(actor: Actor, input: { postId: string }): Promise<Result> {
  const post = await loadPost(input.postId);
  if (!post || !isChannel(post.channel)) return fail("Post not found.");
  if (CHANNEL_META[post.channel].publishable || post.status !== "approved") return fail("Only approved text drafts can be marked as posted.");
  await db.from("posts").update({ status: "published", published_at: new Date().toISOString(), external_id: "manual" }).eq("id", post.id);
  await db.from("topics").update({ status: "published" }).eq("id", post.topic_id);
  await logEvent(post.id, "published", `Marked as posted by hand by ${actor.name}.`);
  return { ok: true };
}

export async function saveMetrics(input: { postId: string; views: number | null; reactions: number | null; clicks: number | null }): Promise<Result> {
  const { error } = await db
    .from("metrics")
    .upsert({ post_id: input.postId, source: "manual", views: input.views, reactions: input.reactions, clicks: input.clicks, fetched_at: new Date().toISOString() }, { onConflict: "post_id,source" });
  return error ? fail("Could not save the numbers.") : { ok: true };
}

export async function resolveAlert(input: { alertId: string }): Promise<Result> {
  const { error } = await db.from("alerts").update({ resolved: true }).eq("id", input.alertId);
  return error ? fail("Could not dismiss the alert.") : { ok: true };
}

export async function updateSettings(
  actor: Actor,
  input: { slots?: Record<string, Slot[]> | undefined; autoApprove?: Record<string, boolean> | undefined },
): Promise<Result> {
  if (actor.role !== "founder") return fail("Only the founder can change settings.");
  if (input.slots) {
    const { error } = await db.from("app_settings").update({ slots: asJson(input.slots), updated_at: new Date().toISOString() }).eq("id", 1);
    if (error) return fail("Could not save the posting times.");
  }
  for (const [pillar, on] of Object.entries(input.autoApprove ?? {})) {
    if (on && !LOW_RISK_PILLARS.includes(pillar)) return fail(`"${pillar}" always needs a human approval.`);
    const { error } = await db.from("pillars").update({ auto_approve: on }).eq("name", pillar);
    if (error) return fail("Could not save auto-approve.");
  }
  return { ok: true };
}

export type PlanItem = { topicId: string; code: string; topic: string; pillar: string; channel: Channel; scheduledAt: string };

/** Picks topics for the next 7 days of Telegram and Discord slots so the month moves toward the pillar mix. */
export async function planWeek(): Promise<Result<{ items: PlanItem[] }>> {
  const now = new Date();
  const end = new Date(now.getTime() + 7 * DAY_MS);
  const monthStart = startOfIstMonth(now);
  const [slots, { data: pillars }, { data: topics }, { data: monthPosts }, { data: upcoming }] = await Promise.all([
    getSlots(),
    db.from("pillars").select("*").order("sort_order"),
    db.from("topics").select("*").eq("status", "new").order("code"),
    db.from("posts").select("id, topics!inner(pillar)").in("status", [...COUNTED]).gte("scheduled_at", monthStart.toISOString()).lt("scheduled_at", addIstMonths(now, 1).toISOString()),
    db.from("posts").select("channel, scheduled_at, topics!inner(pillar)").in("status", [...COUNTED]).gte("scheduled_at", startOfIstWeek(now).toISOString()).lt("scheduled_at", new Date(end.getTime() + 7 * DAY_MS).toISOString()),
  ]);
  const counts = new Map<string, number>();
  for (const p of monthPosts ?? []) counts.set(p.topics.pillar, (counts.get(p.topics.pillar) ?? 0) + 1);
  const taken = new Set((upcoming ?? []).map((p) => `${p.channel}:${p.scheduled_at ? Date.parse(p.scheduled_at) : 0}`));
  const offerWeeks = new Set(
    (upcoming ?? []).filter((p) => p.topics.pillar === OFFER_PILLAR && p.scheduled_at).map((p) => `${p.channel}:${startOfIstWeek(new Date(p.scheduled_at ?? 0)).getTime()}`),
  );
  const pool = [...(topics ?? [])];

  const due: { channel: Channel; at: Date }[] = [];
  for (const channel of ["telegram", "discord"] as const) {
    for (let day = 0; day <= 7; day++) {
      const p = istParts(new Date(startOfIstDay(now).getTime() + day * DAY_MS));
      for (const s of (slots[channel] ?? []).filter((x) => x.dow === p.dow)) {
        const [hh, mm] = s.time.split(":").map(Number);
        const at = istToDate(p.y, p.m, p.d, hh ?? 10, mm ?? 0);
        if (at.getTime() > now.getTime() + 10 * 60_000 && at < end && !taken.has(`${channel}:${at.getTime()}`)) due.push({ channel, at });
      }
    }
  }
  due.sort((a, b) => a.at.getTime() - b.at.getTime());

  const items: PlanItem[] = [];
  for (const slot of due) {
    const total = [...counts.values()].reduce((a, b) => a + b, 0);
    const weekKey = `${slot.channel}:${startOfIstWeek(slot.at).getTime()}`;
    const ranked = [...(pillars ?? [])].sort((a, b) => {
      const gap = (x: typeof a) => x.target_share_percent - (total === 0 ? 0 : ((counts.get(x.name) ?? 0) / total) * 100);
      return gap(b) - gap(a);
    });
    for (const pillar of ranked) {
      if (pillar.name === OFFER_PILLAR && offerWeeks.has(weekKey)) continue;
      const index = pool.findIndex((t) => t.pillar === pillar.name);
      const topic = pool[index];
      if (!topic) continue;
      pool.splice(index, 1);
      counts.set(pillar.name, (counts.get(pillar.name) ?? 0) + 1);
      if (pillar.name === OFFER_PILLAR) offerWeeks.add(weekKey);
      items.push({ topicId: topic.id, code: topic.code, topic: topic.topic, pillar: topic.pillar, channel: slot.channel, scheduledAt: slot.at.toISOString() });
      break;
    }
  }
  return { ok: true, items };
}

/** Launch countdown for the Ragi Choco Cookies: T28 and T25 the week before, T24 on launch day. */
export async function planLaunch(): Promise<Result<{ items: PlanItem[] }>> {
  const now = new Date();
  const p = istParts(now);
  let launch = istToDate(p.y, LAUNCH.month, LAUNCH.day);
  if (launch.getTime() < startOfIstDay(now).getTime()) launch = istToDate(p.y + 1, LAUNCH.month, LAUNCH.day);
  const at = (daysBefore: number, hh: number) => new Date(launch.getTime() - daysBefore * DAY_MS + hh * 3_600_000);
  const wanted: { code: string; channel: Channel; at: Date }[] = [
    { code: "T25", channel: "discord", at: at(9, 18) },
    { code: "T28", channel: "telegram", at: at(8, 10) },
    { code: "T24", channel: "instagram", at: at(0, 9) },
    { code: "T24", channel: "email", at: at(0, 8) },
    { code: "T24", channel: "telegram", at: at(0, 10) },
    { code: "T24", channel: "discord", at: at(0, 18) },
  ];
  const { data: topics } = await db.from("topics").select("*").in("code", ["T24", "T25", "T28"]);
  const { data: existing } = await db.from("posts").select("topic_id, channel").in("topic_id", (topics ?? []).map((t) => t.id)).neq("status", "draft");
  const items: PlanItem[] = [];
  for (const w of wanted) {
    const topic = topics?.find((t) => t.code === w.code);
    if (!topic || w.at.getTime() < now.getTime() + 10 * 60_000) continue;
    if (existing?.some((e) => e.topic_id === topic.id && e.channel === w.channel)) continue;
    items.push({ topicId: topic.id, code: topic.code, topic: topic.topic, pillar: topic.pillar, channel: w.channel, scheduledAt: w.at.toISOString() });
  }
  return { ok: true, items };
}
