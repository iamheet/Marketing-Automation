import { queryOptions, useQuery } from "@tanstack/react-query";
import { getChannelCredentialStateFn, getMe } from "@/lib/app.functions";
import {
  getAlertsFn,
  getChannelStatusFn,
  getEventsFn,
  getMetricsFn,
  getPillarsFn,
  getPostsFn,
  getProductsFn,
  getSettingsFn,
  getTopicsFn,
  type PostEventWithPost,
} from "@/lib/data.functions";
import type { GuardResult } from "@/lib/guardrail";
import type {
  AlertRow,
  ChannelStatusRow,
  MetricRow,
  PillarRow,
  PostRow,
  ProductRow,
  TopicRow,
} from "@/lib/types";

export type Post = PostRow & { topic: { code: string; topic: string; pillar: string } | null };
export type Topic = TopicRow;
export type Pillar = PillarRow;
export type Product = ProductRow;
export type Alert = AlertRow;
export type Metric = MetricRow;
export type ChannelStatus = ChannelStatusRow;
export type PostEvent = PostEventWithPost;

export const guardOf = (post: Post): GuardResult => {
  const g = post.guardrail as unknown as Partial<GuardResult> | null;
  return { ok: g?.ok !== false, violations: Array.isArray(g?.violations) ? g.violations : [] };
};

export const postsQuery = queryOptions({
  queryKey: ["posts"],
  queryFn: () => getPostsFn(),
  refetchInterval: 30_000,
});
export const topicsQuery = queryOptions({ queryKey: ["topics"], queryFn: () => getTopicsFn() });
export const pillarsQuery = queryOptions({ queryKey: ["pillars"], queryFn: () => getPillarsFn() });
export const productsQuery = queryOptions({
  queryKey: ["products"],
  queryFn: () => getProductsFn(),
});
export const alertsQuery = queryOptions({
  queryKey: ["alerts"],
  queryFn: () => getAlertsFn(),
  refetchInterval: 30_000,
});
export const channelStatusQuery = queryOptions({
  queryKey: ["channel_status"],
  queryFn: () => getChannelStatusFn(),
  refetchInterval: 60_000,
});
export const settingsQuery = queryOptions({
  queryKey: ["settings"],
  queryFn: () => getSettingsFn(),
});
export const metricsQuery = queryOptions({ queryKey: ["metrics"], queryFn: () => getMetricsFn() });
export const eventsQuery = queryOptions({
  queryKey: ["events"],
  queryFn: () => getEventsFn(),
  refetchInterval: 30_000,
});
export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: () => getMe(),
  staleTime: 60_000,
});
export const channelCredentialStateQuery = queryOptions({
  queryKey: ["channel_credential_state"],
  queryFn: () => getChannelCredentialStateFn(),
});

/** Every hook here runs only on pages behind the `_authenticated` route guard, which has already
 * confirmed a valid session before this ever mounts — so every query below is simply enabled. */
export function useAppData() {
  const enabled = true;
  const posts = useQuery(postsQuery);
  const topics = useQuery(topicsQuery);
  const pillars = useQuery(pillarsQuery);
  const products = useQuery(productsQuery);
  const alerts = useQuery(alertsQuery);
  const channels = useQuery(channelStatusQuery);
  const settings = useQuery(settingsQuery);
  const me = useQuery(meQuery);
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
    name: me.data?.name ?? "",
    role: me.data?.role ?? "editor",
    isFounder: me.data?.role === "founder",
  };
}
