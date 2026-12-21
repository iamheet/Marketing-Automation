-- Phase 3: self-hosted email+password auth, replacing Supabase Auth entirely.
create table public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text,
  password_hash text not null,
  created_at timestamptz not null default now()
);

-- user_roles.user_id had no foreign key under Supabase (it pointed at auth.users, a table this
-- app's own migrations never had access to). Now that this app owns its users table, give it one.
alter table public.user_roles
  add constraint user_roles_user_id_fkey foreign key (user_id) references public.users(id) on delete cascade;

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_user_id_idx on public.sessions (user_id);

-- Login rate limiting: one row per failed attempt, looked up by email within a recent window.
create table public.login_attempts (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  at timestamptz not null default now()
);
create index login_attempts_email_at_idx on public.login_attempts (email, at desc);
