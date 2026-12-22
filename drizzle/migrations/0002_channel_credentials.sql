-- Lets a founder save Telegram/Discord keys from Settings instead of hand-editing .env on the
-- server. One row per env-var name; a key with no row here just falls back to .env (see
-- src/lib/credentials.server.ts), so existing .env-only deployments keep working untouched.
create table public.channel_credentials (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
