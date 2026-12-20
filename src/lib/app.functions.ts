import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import * as actions from "@/lib/actions.server";
import { refreshMetrics, runChannelChecks, sendTestMessage } from "@/lib/channel-checks.server";

type Ctx = {
  supabase: {
    rpc: (
      fn: "has_role",
      args: { _user_id: string; _role: "founder" },
    ) => PromiseLike<{ data: boolean | null }>;
  };
  userId: string;
  claims: Record<string, unknown>;
};

// Role comes from the roles table, read as the signed-in person; everyone else on the team is an editor.
async function actorOf(context: Ctx): Promise<actions.Actor> {
  const { data } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "founder",
  });
  const claims = context.claims;
  const name =
    typeof claims["name"] === "string" && claims["name"]
      ? claims["name"]
      : typeof claims["email"] === "string" && claims["email"]
        ? claims["email"]
        : "Team member";
  return { userId: context.userId, name, role: data === true ? "founder" : "editor" };
}

const slot = z.object({
  dow: z.number().int().min(0).max(6),
  time: z.string().regex(/^\d{2}:\d{2}$/),
});
const id = z.string().uuid();

export const getMe = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => actorOf(context as Ctx));

export const addTopicFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({ pillar: z.string().min(1).max(80), topic: z.string().trim().min(3).max(300) })
      .parse(d),
  )
  .handler(async ({ data }) => actions.addTopic(data));

export const generatePostFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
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
  .handler(async ({ data, context }) => actions.generatePost(await actorOf(context as Ctx), data));

export const savePostFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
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
  .handler(async ({ data, context }) => actions.savePost(await actorOf(context as Ctx), data));

export const approvePostFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ postId: id, scheduledAt: z.string() }).parse(d))
  .handler(async ({ data, context }) => actions.approvePost(await actorOf(context as Ctx), data));

export const rejectPostFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ postId: id }).parse(d))
  .handler(async ({ data, context }) => actions.rejectPost(await actorOf(context as Ctx), data));

export const reschedulePostFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ postId: id, scheduledAt: z.string() }).parse(d))
  .handler(async ({ data, context }) =>
    actions.reschedulePost(await actorOf(context as Ctx), data),
  );

export const retryPostFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ postId: id }).parse(d))
  .handler(async ({ data, context }) => actions.retryPost(await actorOf(context as Ctx), data));

export const markPostedFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ postId: id }).parse(d))
  .handler(async ({ data, context }) => actions.markPosted(await actorOf(context as Ctx), data));

const count = z.number().int().min(0).max(100_000_000).nullable();
export const saveMetricsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ postId: id, views: count, reactions: count, clicks: count }).parse(d),
  )
  .handler(async ({ data }) => actions.saveMetrics(data));

export const resolveAlertFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ alertId: id }).parse(d))
  .handler(async ({ data }) => actions.resolveAlert(data));

export const updateSettingsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        slots: z.record(z.string(), z.array(slot).max(14)).optional(),
        autoApprove: z.record(z.string(), z.boolean()).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    actions.updateSettings(await actorOf(context as Ctx), data),
  );

export const planWeekFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => actions.planWeek());

export const planLaunchFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => actions.planLaunch());

// Returns only a status per channel. The keys themselves never leave the server.
export const checkChannelsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => runChannelChecks());

export const refreshMetricsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => refreshMetrics());

// Sends one clearly-labelled test message. Never writes a post row, so it is never scheduled content.
export const sendTestMessageFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ channel: z.enum(["telegram", "discord"]) }).parse(d))
  .handler(async ({ data }) => sendTestMessage(data.channel));
