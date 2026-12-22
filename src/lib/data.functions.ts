// Every read the app needs, as server functions. The browser never queries the database
// directly — there is no browser-side database client any more (RLS is gone along with
// Supabase, so a direct client-side query would have nothing enforcing who can read what).
import { createServerFn } from "@tanstack/react-start";
import { pgAdmin, rawSql } from "@/integrations/postgres/client.server";
import { requireSession } from "@/lib/require-session";
import { parseSlots } from "@/lib/time";
import type {
  AlertRow,
  ChannelStatusRow,
  MetricRow,
  PillarRow,
  PostEventRow,
  PostRow,
  ProductRow,
  TopicRow,
} from "@/lib/types";

function unwrap<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

export const getPostsFn = createServerFn({ method: "GET" })
  .middleware([requireSession])
  .handler(async () =>
    unwrap(
      await pgAdmin
        .from<PostRow & { topic: { code: string; topic: string; pillar: string } | null }>("posts")
        .select("*, topic:topics(code, topic, pillar)")
        .order("created_at", { ascending: false })
        .limit(800),
    ),
  );

export const getTopicsFn = createServerFn({ method: "GET" })
  .middleware([requireSession])
  .handler(async () => unwrap(await pgAdmin.from<TopicRow>("topics").select("*").order("code")));

export const getPillarsFn = createServerFn({ method: "GET" })
  .middleware([requireSession])
  .handler(async () =>
    unwrap(await pgAdmin.from<PillarRow>("pillars").select("*").order("sort_order")),
  );

export const getProductsFn = createServerFn({ method: "GET" })
  .middleware([requireSession])
  .handler(async () => unwrap(await pgAdmin.from<ProductRow>("products").select("*").order("sku")));

export const getAlertsFn = createServerFn({ method: "GET" })
  .middleware([requireSession])
  .handler(async () =>
    unwrap(
      await pgAdmin
        .from<AlertRow>("alerts")
        .select("*")
        .eq("resolved", false)
        .order("created_at", { ascending: false })
        .limit(50),
    ),
  );

export const getChannelStatusFn = createServerFn({ method: "GET" })
  .middleware([requireSession])
  .handler(async () => unwrap(await pgAdmin.from<ChannelStatusRow>("channel_status").select("*")));

export const getSettingsFn = createServerFn({ method: "GET" })
  .middleware([requireSession])
  .handler(async () => {
    const row = unwrap(
      await pgAdmin
        .from<{ timezone: string; slots: unknown }>("app_settings")
        .select("timezone, slots")
        .eq("id", 1)
        .maybeSingle(),
    );
    return { timezone: row?.timezone ?? "Asia/Kolkata", slots: parseSlots(row?.slots) };
  });

export const getMetricsFn = createServerFn({ method: "GET" })
  .middleware([requireSession])
  .handler(async () => unwrap(await pgAdmin.from<MetricRow>("metrics").select("*").limit(1000)));

export type PostEventWithPost = PostEventRow & {
  post: { channel: string; topic: { code: string; topic: string } | null } | null;
};

export const getEventsFn = createServerFn({ method: "GET" })
  .middleware([requireSession])
  .handler(async (): Promise<PostEventWithPost[]> => {
    const sql = rawSql();
    const rows = await sql<
      (PostEventRow & {
        post: { channel: string; topic: { code: string; topic: string } | null } | null;
      })[]
    >`
      select pe.*,
        jsonb_build_object(
          'channel', p.channel,
          'topic', jsonb_build_object('code', t.code, 'topic', t.topic)
        ) as post
      from post_events pe
      left join posts p on p.id = pe.post_id
      left join topics t on t.id = p.topic_id
      order by pe.at desc
      limit 300
    `;
    return rows.map((r) => ({ ...r, post: r.post?.channel ? r.post : null }));
  });
