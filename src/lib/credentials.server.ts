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

// Read from the database on every call, never cached: the web app and the worker are separate
// processes, so a cache in the worker would keep using old keys after a founder saves new ones.
async function load(): Promise<Record<string, string>> {
  const { data, error } = await db.from("channel_credentials").select("*");
  // Never fall back to .env on a failed read: it may hold an older key or a different channel.
  if (error) throw new Error(`Could not read channel keys: ${error.message}`);
  return Object.fromEntries(
    ((data as { key: string; value: string }[] | null) ?? []).map((row) => [row.key, row.value]),
  );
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
  for (const key of EDITABLE_KEYS) {
    const value = fields[key];
    if (!value || value.trim() === "") continue;
    const { error } = await db
      .from("channel_credentials")
      .upsert(
        { key, value: value.trim(), updated_at: new Date().toISOString() },
        { onConflict: "key" },
      );
    if (error) throw new Error(`Could not save ${key}: ${error.message}`);
  }
}
