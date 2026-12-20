import { queryOptions, useQuery } from "@tanstack/react-query";
import { lovable } from "@/integrations/lovable-client";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { getMe } from "@/lib/app.functions";
import type { GuardResult } from "@/lib/guardrail";
import { parseSlots } from "@/lib/time";

export type Post = Tables<"posts"> & { topic: { code: string; topic: string; pillar: string } | null };
export type Topic = Tables<"topics">;
export type Pillar = Tables<"pillars">;
export type Product = Tables<"products">;
export type Alert = Tables<"alerts">;
export type Metric = Tables<"metrics">;
export type ChannelStatus = Tables<"channel_status">;
export type PostEvent = Tables<"post_events"> & {
  post: { channel: string; topic: { code: string; topic: string } | null } | null;
};

export const guardOf = (post: Post): GuardResult => {
  const g = post.guardrail as unknown as Partial<GuardResult> | null;
  return { ok: g?.ok !== false, violations: Array.isArray(g?.violations) ? g.violations : [] };
};

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

export const postsQuery = queryOptions({
  queryKey: ["posts"],
  queryFn: async () =>
    unwrap(await supabase.from("posts").select("*, topic:topics(code, topic, pillar)").order("created_at", { ascending: false }).limit(800)) as Post[],
  refetchInterval: 30_000,
});
export const topicsQuery = queryOptions({
  queryKey: ["topics"],
  queryFn: async () => unwrap(await supabase.from("topics").select("*").order("code")),
});
export const pillarsQuery = queryOptions({
  queryKey: ["pillars"],
  queryFn: async () => unwrap(await supabase.from("pillars").select("*").order("sort_order")),
});
export const productsQuery = queryOptions({
  queryKey: ["products"],
  queryFn: async () => unwrap(await supabase.from("products").select("*").order("sku")),
});
export const alertsQuery = queryOptions({
  queryKey: ["alerts"],
  queryFn: async () => unwrap(await supabase.from("alerts").select("*").eq("resolved", false).order("created_at", { ascending: false }).limit(50)),
  refetchInterval: 30_000,
});
export const channelStatusQuery = queryOptions({
  queryKey: ["channel_status"],
  queryFn: async () => unwrap(await supabase.from("channel_status").select("*")),
  refetchInterval: 60_000,
});
export const settingsQuery = queryOptions({
  queryKey: ["settings"],
  queryFn: async () => {
    const { data: row, error } = await supabase.from("app_settings").select("*").eq("id", 1).maybeSingle();
    if (error) throw new Error(error.message);
    return { timezone: row?.timezone ?? "Asia/Kolkata", slots: parseSlots(row?.slots) };
  },
});
export const metricsQuery = queryOptions({
  queryKey: ["metrics"],
  queryFn: async () => unwrap(await supabase.from("metrics").select("*").limit(1000)),
});
export const eventsQuery = queryOptions({
  queryKey: ["events"],
  queryFn: async () =>
    unwrap(
      await supabase.from("post_events").select("*, post:posts(channel, topic:topics(code, topic))").order("at", { ascending: false }).limit(300),
    ) as PostEvent[],
  refetchInterval: 30_000,
});
export const meQuery = queryOptions({ queryKey: ["me"], queryFn: () => getMe(), staleTime: 60_000 });

/** Private data loads only once the browser confirms the session. */
export function useAppData() {
  const { data: session } = lovable.auth.useSession();
  const enabled = !!session;
  const posts = useQuery({ ...postsQuery, enabled });
  const topics = useQuery({ ...topicsQuery, enabled });
  const pillars = useQuery({ ...pillarsQuery, enabled });
  const products = useQuery({ ...productsQuery, enabled });
  const alerts = useQuery({ ...alertsQuery, enabled });
  const channels = useQuery({ ...channelStatusQuery, enabled });
  const settings = useQuery({ ...settingsQuery, enabled });
  const me = useQuery({ ...meQuery, enabled });
  const all = [posts, topics, pillars, products, alerts, channels, settings];
  const error = all.find((q) => q.error)?.error ?? null;
  return {
    enabled,
    loading: all.some((q) => q.isPending),
    error,
    posts: posts.data ?? [],
    topics: topics.data ?? [],
    pillars: pillars.data ?? [],
    products: products.data ?? [],
    alerts: alerts.data ?? [],
    channels: channels.data ?? [],
    slots: settings.data?.slots ?? {},
    role: me.data?.role ?? "editor",
    isFounder: me.data?.role === "founder",
  };
}
