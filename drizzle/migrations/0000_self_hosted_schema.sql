-- Self-hosted schema for Millet Mama Autopilot: plain PostgreSQL, no Supabase.
-- Same table and column names as the original Lovable/Supabase schema (preserved on the
-- `lovable-original` tag). Removed, because they have no meaning outside Supabase: the
-- `has_role()` SQL function and every `create policy` (row-level security tied to
-- `auth.uid()`), `enable row level security`, and every `grant ... to authenticated /
-- service_role` (Supabase-only roles that do not exist in plain Postgres). Authorization now
-- lives in server code (Phase 3), not in the database.
create type public.app_role as enum ('founder', 'editor');
create type public.post_status as enum ('draft','needs_review','approved','scheduled','publishing','published','failed','blocked');

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  role public.app_role not null,
  unique (user_id, role)
);

create table public.pillars (
  name text primary key,
  description text not null default '',
  target_share_percent integer not null,
  best_channels text[] not null default '{}',
  auto_approve boolean not null default false,
  sort_order integer not null default 0
);

create table public.products (
  sku text primary key,
  name text not null,
  price_inr integer not null,
  pack_size text not null,
  key_facts text not null default '',
  sweetened_with text not null default 'none'
);

create table public.topics (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  pillar text not null references public.pillars(name) on update cascade,
  topic text not null,
  status text not null default 'new',
  created_at timestamptz not null default now()
);
create index topics_pillar_idx on public.topics (pillar);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.topics(id) on delete cascade,
  channel text not null,
  body text not null default '',
  subject text,
  hashtags text[] not null default '{}',
  image_url text,
  status public.post_status not null default 'draft',
  risk_level text not null default 'high',
  guardrail jsonb not null default '{"ok":true,"violations":[]}'::jsonb,
  scheduled_at timestamptz,
  approved_by uuid,
  approved_by_name text,
  approved_at timestamptz,
  published_at timestamptz,
  external_id text,
  attempt_count integer not null default 0,
  next_attempt_at timestamptz,
  last_error text,
  idempotency_key text not null unique default gen_random_uuid()::text,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index posts_topic_id_idx on public.posts (topic_id);
create index posts_status_sched_idx on public.posts (status, scheduled_at);
create index posts_channel_sched_idx on public.posts (channel, scheduled_at);

create table public.post_events (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  event text not null,
  detail text,
  at timestamptz not null default now()
);
create index post_events_post_id_idx on public.post_events (post_id, at desc);
create index post_events_at_idx on public.post_events (at desc);

create table public.metrics (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  source text not null default 'manual',
  views integer,
  reactions integer,
  clicks integer,
  fetched_at timestamptz not null default now(),
  unique (post_id, source)
);

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  type text not null,
  message text not null,
  post_id uuid references public.posts(id) on delete cascade,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);
create index alerts_post_id_idx on public.alerts (post_id);
create index alerts_open_idx on public.alerts (resolved, created_at desc);

create table public.channel_status (
  channel text primary key,
  state text not null default 'not_configured',
  detail text,
  checked_at timestamptz
);

create table public.app_settings (
  id integer primary key default 1 check (id = 1),
  timezone text not null default 'Asia/Kolkata',
  slots jsonb not null,
  updated_at timestamptz not null default now()
);
