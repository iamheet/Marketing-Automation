import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import * as actions from "@/lib/actions.server";
import { addEditor, listTeam, setUserRole, type Role, type SessionUser } from "@/lib/auth.server";
import { requireSession } from "@/lib/require-session";
import { refreshMetrics, runChannelChecks, sendTestMessage } from "@/lib/channel-checks.server";
import { saveCredentials, savedKeys } from "@/lib/credentials.server";

type Ctx = { user: SessionUser };

// Role comes straight off the validated session; no extra lookup needed.
function actorOf(context: Ctx): actions.Actor {
  const { user } = context;
  return { userId: user.userId, name: user.name || user.email, role: user.role };
}

const slot = z.object({
  dow: z.number().int().min(0).max(6),
  time: z.string().regex(/^\d{2}:\d{2}$/),
});
const id = z.string().uuid();

export const getMe = createServerFn({ method: "GET" })
  .middleware([requireSession])
  .handler(async ({ context }) => actorOf(context as Ctx));

export const addTopicFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) =>
    z
      .object({ pillar: z.string().min(1).max(80), topic: z.string().trim().min(3).max(300) })
      .parse(d),
  )
  .handler(async ({ data }) => actions.addTopic(data));

export const generatePostFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) =>
    z
      .object({
        topicId: id,
        channel: z.string(),
        scheduledAt: z.string().optional(),
        postId: id.optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => actions.generatePost(actorOf(context as Ctx), data));

export const savePostFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) =>
    z
      .object({
        postId: id,
        body: z.string().max(6000),
        subject: z.string().max(200).optional(),
        hashtags: z.array(z.string().max(60)).max(20),
        imageUrl: z.string().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => actions.savePost(actorOf(context as Ctx), data));

export const approvePostFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) => z.object({ postId: id, scheduledAt: z.string() }).parse(d))
  .handler(async ({ data, context }) => actions.approvePost(actorOf(context as Ctx), data));

export const rejectPostFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) => z.object({ postId: id }).parse(d))
  .handler(async ({ data, context }) => actions.rejectPost(actorOf(context as Ctx), data));

export const reschedulePostFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) => z.object({ postId: id, scheduledAt: z.string() }).parse(d))
  .handler(async ({ data, context }) => actions.reschedulePost(actorOf(context as Ctx), data));

export const retryPostFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) => z.object({ postId: id }).parse(d))
  .handler(async ({ data, context }) => actions.retryPost(actorOf(context as Ctx), data));

export const markPostedFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) => z.object({ postId: id }).parse(d))
  .handler(async ({ data, context }) => actions.markPosted(actorOf(context as Ctx), data));

const count = z.number().int().min(0).max(100_000_000).nullable();
export const saveMetricsFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) =>
    z.object({ postId: id, views: count, reactions: count, clicks: count }).parse(d),
  )
  .handler(async ({ data }) => actions.saveMetrics(data));

export const resolveAlertFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) => z.object({ alertId: id }).parse(d))
  .handler(async ({ data }) => actions.resolveAlert(data));

export const updateSettingsFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) =>
    z
      .object({
        slots: z.record(z.string(), z.array(slot).max(14)).optional(),
        autoApprove: z.record(z.string(), z.boolean()).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => actions.updateSettings(actorOf(context as Ctx), data));

export const planWeekFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .handler(async () => actions.planWeek());

export const planLaunchFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .handler(async () => actions.planLaunch());

// Returns only a status per channel. The keys themselves never leave the server.
export const checkChannelsFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .handler(async () => runChannelChecks());

export const refreshMetricsFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .handler(async () => refreshMetrics());

// Sends one clearly-labelled test message. Never writes a post row, so it is never scheduled content.
export const sendTestMessageFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) => z.object({ channel: z.enum(["telegram", "discord"]) }).parse(d))
  .handler(async ({ data }) => sendTestMessage(data.channel));

// Which Telegram/Discord keys a founder has already saved from Settings — never the values.
export const getChannelCredentialStateFn = createServerFn({ method: "GET" })
  .middleware([requireSession])
  .handler(async () => [...(await savedKeys())]);

// Saves Telegram/Discord keys so they can be changed from Settings instead of hand-editing
// .env on the server. Blank fields are left alone; keys are never read back to the browser.
export const updateChannelCredentialsFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) =>
    z
      .object({
        TELEGRAM_BOT_TOKEN: z.string().max(200).optional(),
        TELEGRAM_CHAT_ID: z.string().max(100).optional(),
        DISCORD_WEBHOOK_URL: z.string().max(500).optional(),
        DISCORD_BOT_TOKEN: z.string().max(200).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const actor = actorOf(context as Ctx);
    if (actor.role !== "founder")
      return { ok: false as const, error: "Only the founder can change channel keys." };
    await saveCredentials(data);
    return { ok: true as const };
  });

// --- Team / roles (founder only changes a role; anyone signed in can see the team list) ---

export const listTeamFn = createServerFn({ method: "GET" })
  .middleware([requireSession])
  .handler(async () => listTeam());

export const setUserRoleFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) =>
    z.object({ userId: id, role: z.enum(["founder", "editor"]) as z.ZodType<Role> }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const actor = actorOf(context as Ctx);
    if (actor.role !== "founder")
      return { ok: false as const, error: "Only the founder can change roles." };
    await setUserRole(data.userId, data.role);
    return { ok: true as const };
  });

export const addEditorFn = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .inputValidator((d) =>
    z
      .object({
        email: z.string().trim().min(3).max(200),
        name: z.string().trim().max(100),
        password: z.string().min(10).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const actor = actorOf(context as Ctx);
    if (actor.role !== "founder")
      return { ok: false as const, error: "Only the founder can add accounts." };
    return addEditor(data.email, data.name, data.password);
  });
