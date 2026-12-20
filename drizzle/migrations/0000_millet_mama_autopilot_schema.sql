create type public.app_role as enum ('founder', 'editor');
create type public.post_status as enum ('draft','needs_review','approved','scheduled','publishing','published','failed','blocked');

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  role public.app_role not null,
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "Users read own roles" on public.user_roles for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;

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

grant select on public.pillars, public.products, public.topics, public.posts, public.post_events, public.metrics, public.alerts, public.channel_status, public.app_settings to authenticated;
grant all on public.pillars, public.products, public.topics, public.posts, public.post_events, public.metrics, public.alerts, public.channel_status, public.app_settings to service_role;

alter table public.pillars enable row level security;
alter table public.products enable row level security;
alter table public.topics enable row level security;
alter table public.posts enable row level security;
alter table public.post_events enable row level security;
alter table public.metrics enable row level security;
alter table public.alerts enable row level security;
alter table public.channel_status enable row level security;
alter table public.app_settings enable row level security;

create policy "Team reads pillars" on public.pillars for select to authenticated using (true);
create policy "Team reads products" on public.products for select to authenticated using (true);
create policy "Team reads topics" on public.topics for select to authenticated using (true);
create policy "Team reads posts" on public.posts for select to authenticated using (true);
create policy "Team reads post events" on public.post_events for select to authenticated using (true);
create policy "Team reads metrics" on public.metrics for select to authenticated using (true);
create policy "Team reads alerts" on public.alerts for select to authenticated using (true);
create policy "Team reads channel status" on public.channel_status for select to authenticated using (true);
create policy "Team reads settings" on public.app_settings for select to authenticated using (true);

insert into public.user_roles (user_id, role) values ('149609fc-7ca4-4b7f-b4b0-7c1af53796ae', 'founder') on conflict do nothing;

insert into public.pillars (name, description, target_share_percent, best_channels, sort_order) values
 ('Millet 101', 'Simple, friendly explainers about millets and how to eat them.', 25, '{Instagram,LinkedIn,Email}', 1),
 ('Snack moments', 'Everyday moments where a crunchy snack fits in.', 25, '{Instagram,WhatsApp}', 2),
 ('Behind the scenes', 'The Pune kitchen, the team and how things get made.', 20, '{Instagram,LinkedIn}', 3),
 ('Founder journey', 'First-person lessons from building Millet Mama.', 15, '{LinkedIn}', 4),
 ('Offers and launches', 'Launches, restocks, combos and limited offers.', 15, '{Instagram,Email,WhatsApp}', 5);

insert into public.products (sku, name, price_inr, pack_size, key_facts, sweetened_with) values
 ('MM-RCH-01','Ragi Chips Classic Salted',99,'70 g','Baked; no maida; 5 g protein per pack','none'),
 ('MM-JPF-02','Masala Jowar Puffs',89,'60 g','Puffed not fried; mild spice','none'),
 ('MM-BCK-03','Bajra Jaggery Cookies',179,'150 g','Sweetened with jaggery; no refined sugar','jaggery'),
 ('MM-FMX-04','Foxtail Millet Breakfast Mix',249,'300 g','Ready in 5 minutes; just add milk or curd','none'),
 ('MM-RCC-05','Ragi Choco Cookies (launching 15 Jan)',199,'150 g','Dark chocolate; ragi flour; no maida','cane sugar'),
 ('MM-MXN-06','Millet Namkeen Mix',149,'200 g','Roasted; tiffin-size packs inside','none'),
 ('MM-KDS-07','Kids Tiffin Pack (5 mini packs)',249,'5 x 25 g','Assorted chips and puffs','none'),
 ('MM-GFT-08','Sankranti Gift Box',599,'6 items','Seasonal; limited stock','jaggery');

insert into public.topics (code, pillar, topic) values
 ('T01','Millet 101','What exactly is a millet and why did our grandparents eat it'),
 ('T02','Millet 101','Ragi vs jowar vs bajra: a quick guide to telling them apart'),
 ('T03','Millet 101','How millets are grown with less water than rice'),
 ('T04','Millet 101','Myth or fact: millets taste bland'),
 ('T05','Millet 101','Three easy ways to add millets to breakfast'),
 ('T06','Millet 101','Reading a snack label in 30 seconds'),
 ('T07','Snack moments','The 4pm desk slump and what to keep in your drawer'),
 ('T08','Snack moments','Tiffin ideas kids actually finish'),
 ('T09','Snack moments','Road trip snack box checklist'),
 ('T10','Snack moments','Movie night without the greasy fingers'),
 ('T11','Snack moments','Monsoon chai and something crunchy'),
 ('T12','Snack moments','Exam season snacking for students'),
 ('T13','Behind the scenes','A day in our Pune kitchen'),
 ('T14','Behind the scenes','The batch we threw away and what we learned'),
 ('T15','Behind the scenes','Meet the person who packs your order'),
 ('T16','Behind the scenes','Why our packaging changed'),
 ('T17','Behind the scenes','How we test a new flavour'),
 ('T18','Founder journey','Why I left my dietitian job to sell snacks'),
 ('T19','Founder journey','Our first 100 orders came from one WhatsApp group'),
 ('T20','Founder journey','The pricing mistake that almost sank us'),
 ('T21','Founder journey','Running a 6-person company with no marketing team'),
 ('T22','Founder journey','What quick-commerce taught us about demand'),
 ('T23','Founder journey','Saying no to a big retail deal'),
 ('T24','Offers and launches','Launching Ragi Choco Cookies on 15 January'),
 ('T25','Offers and launches','Weekend combo: chips plus cookies'),
 ('T26','Offers and launches','Restock alert: Masala Jowar Puffs are back'),
 ('T27','Offers and launches','Free shipping week for repeat customers'),
 ('T28','Offers and launches','Gift box for Makar Sankranti'),
 ('T29','Snack moments','Office snack box for teams'),
 ('T30','Millet 101','Why we bake instead of fry (note: only true for baked products; do not say the puffs are baked)');

insert into public.channel_status (channel, state, detail) values
 ('telegram','not_configured','Bot token and channel not added yet'),
 ('discord','not_configured','Webhook not added yet');

insert into public.app_settings (id, timezone, slots) values (1, 'Asia/Kolkata',
 '{"telegram":[{"dow":1,"time":"10:00"},{"dow":4,"time":"10:00"}],"discord":[{"dow":3,"time":"18:00"}],"instagram":[{"dow":1,"time":"19:00"},{"dow":3,"time":"19:00"},{"dow":5,"time":"19:00"},{"dow":6,"time":"11:00"}],"linkedin":[{"dow":2,"time":"09:00"},{"dow":4,"time":"09:00"},{"dow":6,"time":"09:00"}],"email":[{"dow":5,"time":"08:00"}]}'::jsonb);