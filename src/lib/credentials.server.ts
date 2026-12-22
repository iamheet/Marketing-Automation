// Lets a founder save Telegram/Discord keys from Settings instead of hand-editing .env on the
// server. Reads `@/integrations/postgres/client.server` directly, not `@/lib/db.server`, because
// db.server.ts imports channels.server.ts (for alert notifications), which imports this file —
// importing db.server.ts here would make that a cycle.
import { pgAdmin as db } from "@/integrations/postgres/client.server";

export const EDITABLE_KEYS = [
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_CHAT_ID",
  "DISCORD_WEBHOOK_URL",
  "DISCORD_BOT_TOKEN",
] as const;
export type EditableKey = (typeof EDITABLE_KEYS)[number];

let cache: Record<string, string> | null = null;

async function load(): Promise<Record<string, string>> {
  if (cache) return cache;
  const { data } = await db.from("channel_credentials").select("*");
  cache = Object.fromEntries(
    ((data as { key: string; value: string }[] | null) ?? []).map((row) => [row.key, row.value]),
  );
  return cache;
}

/** The value saved in Settings, or the matching .env value when nothing has been saved here. */
export async function env(name: string): Promise<string> {
  const stored = (await load())[name];
  return (stored && stored.trim() !== "" ? stored : (process.env[name] ?? "")).trim();
}

/** Which editable keys have a value saved in Settings (DB), not counting .env fallbacks. */
export async function savedKeys(): Promise<Set<EditableKey>> {
  const stored = await load();
  return new Set(EDITABLE_KEYS.filter((key) => (stored[key] ?? "").trim() !== ""));
}

/** Blank fields are ignored, so leaving one empty keeps whatever is already saved for it. */
export async function saveCredentials(fields: Partial<Record<EditableKey, string | undefined>>) {
  const current = await load();
  for (const key of EDITABLE_KEYS) {
    const value = fields[key];
    if (!value || value.trim() === "") continue;
    const trimmed = value.trim();
    await db
      .from("channel_credentials")
      .upsert({ key, value: trimmed, updated_at: new Date().toISOString() }, { onConflict: "key" });
    current[key] = trimmed;
  }
}
