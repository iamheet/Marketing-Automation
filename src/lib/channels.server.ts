// Channel adapters. Keys are read from server secrets (Settings, falling back to .env) inside
// each call and never leave the server: results carry only a status and a plain-English reason.
import type { Channel } from "@/lib/brand";
import { env } from "@/lib/credentials.server";

export type PublishInput = { text: string; imageUrl: string | null; idempotencyKey: string };
export type PublishResult =
  | { kind: "ok"; externalId: string }
  | { kind: "transient"; reason: string; retryAfterSec?: number }
  | { kind: "permanent"; reason: string; tokenInvalid: boolean }
  | { kind: "unknown"; reason: string };
export type ChannelCheck = {
  state:
    "connected" | "token_invalid" | "chat_not_found" | "not_admin" | "not_configured" | "error";
  detail: string;
};
export interface ChannelAdapter {
  channel: Channel;
  label: string;
  isConfigured(): Promise<boolean>;
  check(): Promise<ChannelCheck>;
  publish(input: PublishInput): Promise<PublishResult>;
}

const TIMEOUT_MS = 20_000;

type Call = { status: number; json: Record<string, unknown> } | { failure: "timeout" | "network" };
async function call(url: string, init: RequestInit): Promise<Call> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, json };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return { failure: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network" };
  }
}
const jsonPost = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
function networkResult(label: string, failure: "timeout" | "network"): PublishResult {
  return failure === "timeout"
    ? {
        kind: "unknown",
        reason: `${label} did not answer in time, so the post may or may not have gone out. Check the channel before retrying.`,
      }
    : { kind: "transient", reason: `Could not reach ${label} (network error).` };
}

// ---------- Telegram (Bot API) ----------
const tgUrl = async (method: string) =>
  `https://api.telegram.org/bot${await env("TELEGRAM_BOT_TOKEN")}/${method}`;
const tgDescription = (json: Record<string, unknown>) =>
  typeof json["description"] === "string" ? json["description"] : "Unknown error";

const telegram: ChannelAdapter = {
  channel: "telegram",
  label: "Telegram",
  async isConfigured() {
    return (await env("TELEGRAM_BOT_TOKEN")) !== "" && (await env("TELEGRAM_CHAT_ID")) !== "";
  },
  async check() {
    if (!(await this.isConfigured()))
      return { state: "not_configured", detail: "Bot token and channel ID are not added yet." };
    const me = await call(await tgUrl("getMe"), { method: "GET" });
    if ("failure" in me)
      return { state: "error", detail: "Could not reach Telegram. Try again in a minute." };
    if (me.status === 401 || me.status === 404) {
      return {
        state: "token_invalid",
        detail: "Telegram rejected the bot token. It was revoked or mistyped.",
      };
    }
    if (me.status !== 200)
      return { state: "error", detail: `Telegram answered: ${tgDescription(me.json)}` };
    const botId = (me.json["result"] as { id?: number } | undefined)?.id;

    const chatId = await env("TELEGRAM_CHAT_ID");
    const chat = await call(await tgUrl("getChat"), jsonPost({ chat_id: chatId }));
    if ("failure" in chat)
      return { state: "error", detail: "Could not reach Telegram. Try again in a minute." };
    if (chat.status !== 200) {
      return {
        state: "chat_not_found",
        detail: `Telegram cannot find that chat (${tgDescription(chat.json)}). Check the channel ID or @username in Settings.`,
      };
    }
    const result = chat.json["result"] as { title?: string } | undefined;
    const title = result?.title ?? "your channel";

    // getChat only confirms the bot can see the channel, not that it can post. A free,
    // read-only getChatMember call tells the two apart without sending anything.
    if (typeof botId === "number") {
      const member = await call(
        await tgUrl("getChatMember"),
        jsonPost({ chat_id: chatId, user_id: botId }),
      );
      if (!("failure" in member) && member.status === 200) {
        const status = (member.json["result"] as { status?: string } | undefined)?.status;
        if (status !== "administrator" && status !== "creator") {
          return {
            state: "not_admin",
            detail: `The bot can see "${title}" but is not an admin there, so it cannot post. Add it as an admin with "Post Messages" permission.`,
          };
        }
      }
    }
    return { state: "connected", detail: `Bot can post to "${title}".` };
  },
  async publish({ text, imageUrl }) {
    const chatId = await env("TELEGRAM_CHAT_ID");
    const usePhoto = imageUrl !== null && text.length <= 1024;
    const res = await call(
      await tgUrl(usePhoto ? "sendPhoto" : "sendMessage"),
      jsonPost(
        usePhoto ? { chat_id: chatId, photo: imageUrl, caption: text } : { chat_id: chatId, text },
      ),
    );
    if ("failure" in res) return networkResult("Telegram", res.failure);
    const description = tgDescription(res.json);
    if (res.status === 200 && res.json["ok"] === true) {
      const result = res.json["result"] as { message_id?: number } | undefined;
      return { kind: "ok", externalId: String(result?.message_id ?? "") };
    }
    if (res.status === 429) {
      const params = res.json["parameters"] as { retry_after?: number } | undefined;
      return {
        kind: "transient",
        reason: "Telegram asked us to slow down.",
        ...(typeof params?.retry_after === "number" ? { retryAfterSec: params.retry_after } : {}),
      };
    }
    if (res.status >= 500)
      return { kind: "transient", reason: `Telegram had a server problem (${res.status}).` };
    if (res.status === 401 || res.status === 404) {
      return {
        kind: "permanent",
        tokenInvalid: true,
        reason: "Telegram rejected the bot token. It was revoked or is invalid.",
      };
    }
    if (res.status === 403) {
      return {
        kind: "permanent",
        tokenInvalid: false,
        reason: `The bot is not allowed to post in the channel (${description}). Add it back as an admin.`,
      };
    }
    return {
      kind: "permanent",
      tokenInvalid: false,
      reason: `Telegram refused the message: ${description}`,
    };
  },
};

// ---------- Discord (webhook) ----------
const discordUrl = () => env("DISCORD_WEBHOOK_URL");
const discordValid = async () =>
  /^https:\/\/(?:[a-z]+\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(
    await discordUrl(),
  );

const discord: ChannelAdapter = {
  channel: "discord",
  label: "Discord",
  async isConfigured() {
    return (await discordUrl()) !== "";
  },
  async check() {
    if (!(await this.isConfigured()))
      return { state: "not_configured", detail: "Webhook is not added yet." };
    if (!(await discordValid()))
      return {
        state: "token_invalid",
        detail: "The saved value is not a Discord webhook address.",
      };
    const res = await call(await discordUrl(), { method: "GET" });
    if ("failure" in res)
      return { state: "error", detail: "Could not reach Discord. Try again in a minute." };
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      return {
        state: "token_invalid",
        detail: "Discord says this webhook was deleted or is invalid.",
      };
    }
    if (res.status !== 200)
      return { state: "error", detail: `Discord answered with status ${res.status}.` };
    const name = typeof res.json["name"] === "string" ? res.json["name"] : "webhook";
    return { state: "connected", detail: `Webhook "${name}" is ready.` };
  },
  async publish({ text, imageUrl }) {
    if (!(await discordValid())) {
      return {
        kind: "permanent",
        tokenInvalid: true,
        reason: "The saved value is not a Discord webhook address.",
      };
    }
    const res = await call(
      `${await discordUrl()}?wait=true`,
      jsonPost({
        content: text,
        allowed_mentions: { parse: [] },
        ...(imageUrl ? { embeds: [{ image: { url: imageUrl } }] } : {}),
      }),
    );
    if ("failure" in res) return networkResult("Discord", res.failure);
    if (res.status === 200 && typeof res.json["id"] === "string")
      return { kind: "ok", externalId: res.json["id"] };
    if (res.status === 429) {
      const retry = res.json["retry_after"];
      return {
        kind: "transient",
        reason: "Discord asked us to slow down.",
        ...(typeof retry === "number" ? { retryAfterSec: Math.ceil(retry) } : {}),
      };
    }
    if (res.status >= 500)
      return { kind: "transient", reason: `Discord had a server problem (${res.status}).` };
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      return {
        kind: "permanent",
        tokenInvalid: true,
        reason: "Discord says this webhook was deleted or is invalid.",
      };
    }
    const message =
      typeof res.json["message"] === "string" ? res.json["message"] : `status ${res.status}`;
    return {
      kind: "permanent",
      tokenInvalid: false,
      reason: `Discord refused the message: ${message}`,
    };
  },
};

// LinkedIn, Instagram and Email plug in here later by implementing ChannelAdapter.
const ADAPTERS: Partial<Record<Channel, ChannelAdapter>> = { telegram, discord };
export const getAdapter = (channel: string): ChannelAdapter | undefined =>
  ADAPTERS[channel as Channel];
export const allAdapters = (): ChannelAdapter[] => Object.values(ADAPTERS);

export const alertChatConfigured = async () =>
  (await env("ALERT_TELEGRAM_CHAT_ID")) !== "" && (await env("TELEGRAM_BOT_TOKEN")) !== "";
export const discordBotConfigured = async () => (await env("DISCORD_BOT_TOKEN")) !== "";

/** Telegram DM to the founder. Silent when not configured or when Telegram itself is down. */
export async function notifyFounder(text: string) {
  if (!(await alertChatConfigured())) return;
  await call(
    await tgUrl("sendMessage"),
    jsonPost({ chat_id: await env("ALERT_TELEGRAM_CHAT_ID"), text: text.slice(0, 3500) }),
  );
}

/** Reaction count of one Discord message; needs the optional bot token. */
export async function discordReactions(messageId: string): Promise<number | null> {
  if (!(await discordBotConfigured()) || !(await discordValid())) return null;
  const hook = await call(await discordUrl(), { method: "GET" });
  if ("failure" in hook || hook.status !== 200 || typeof hook.json["channel_id"] !== "string")
    return null;
  const res = await call(
    `https://discord.com/api/v10/channels/${hook.json["channel_id"]}/messages/${messageId}`,
    {
      method: "GET",
      headers: { Authorization: `Bot ${await env("DISCORD_BOT_TOKEN")}` },
    },
  );
  if ("failure" in res || res.status !== 200) return null;
  const reactions = Array.isArray(res.json["reactions"])
    ? (res.json["reactions"] as { count?: number }[])
    : [];
  return reactions.reduce((sum, r) => sum + (r.count ?? 0), 0);
}
