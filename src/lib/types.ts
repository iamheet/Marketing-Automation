// Plain row types matching drizzle/schema.ts exactly (snake_case, as the database and the
// Postgres compatibility shim both return them) — safe to import from client code, unlike
// anything under db.server.ts.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type PostStatus =
  | "draft"
  | "needs_review"
  | "approved"
  | "scheduled"
  | "publishing"
  | "published"
  | "failed"
  | "blocked";

export type PostRow = {
  id: string;
  topic_id: string;
  channel: string;
  body: string;
  subject: string | null;
  hashtags: string[];
  image_url: string | null;
  status: PostStatus;
  risk_level: string;
  guardrail: Json;
  scheduled_at: string | null;
  approved_by: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  published_at: string | null;
  external_id: string | null;
  attempt_count: number;
  next_attempt_at: string | null;
  last_error: string | null;
  idempotency_key: string;
  created_by: string | null;
  created_at: string;
};

export type TopicRow = {
  id: string;
  code: string;
  pillar: string;
  topic: string;
  status: string;
  created_at: string;
};

export type PillarRow = {
  name: string;
  description: string;
  target_share_percent: number;
  best_channels: string[];
  auto_approve: boolean;
  sort_order: number;
};

export type ProductRow = {
  sku: string;
  name: string;
  price_inr: number;
  pack_size: string;
  key_facts: string;
  sweetened_with: string;
};

export type AlertRow = {
  id: string;
  type: string;
  message: string;
  post_id: string | null;
  resolved: boolean;
  created_at: string;
};

export type MetricRow = {
  id: string;
  post_id: string;
  source: string;
  views: number | null;
  reactions: number | null;
  clicks: number | null;
  fetched_at: string;
};

export type ChannelStatusRow = {
  channel: string;
  state: string;
  detail: string | null;
  checked_at: string | null;
};

export type PostEventRow = {
  id: string;
  post_id: string;
  event: string;
  detail: string | null;
  at: string;
};

export type Role = "founder" | "editor";
export type SessionUser = { userId: string; email: string; name: string | null; role: Role };
