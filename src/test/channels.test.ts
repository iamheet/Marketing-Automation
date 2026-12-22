import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendTestMessage } from "@/lib/channel-checks.server";
import { getAdapter } from "@/lib/channels.server";

// No keys saved in Settings, so every value comes from process.env below.
vi.mock("@/integrations/postgres/client.server", () => ({
  pgAdmin: { from: () => ({ select: () => Promise.resolve({ data: [], error: null }) }) },
}));

// Simulates exactly what the QA checklist asks for items 11 and 12: a wrong token (permanent,
// no retry) and a forced 5xx (transient, retries with backoff), for both channels — without
// touching a real Telegram bot or Discord webhook.
const envBackup = { ...process.env };
beforeEach(() => {
  process.env["TELEGRAM_BOT_TOKEN"] = "test-token";
  process.env["TELEGRAM_CHAT_ID"] = "test-chat";
  process.env["DISCORD_WEBHOOK_URL"] = "https://discord.com/api/webhooks/123/abcDEF";
});
afterEach(() => {
  process.env = { ...envBackup };
  vi.unstubAllGlobals();
});

const fetchJson = (status: number, body: unknown) =>
  vi.fn().mockResolvedValue({ status, json: () => Promise.resolve(body) });

describe("Telegram adapter failure handling", () => {
  it("a revoked/wrong bot token is permanent and flags the token as invalid (no retry)", async () => {
    vi.stubGlobal("fetch", fetchJson(401, { ok: false, description: "Unauthorized" }));
    const result = await getAdapter("telegram")!.publish({
      text: "hello",
      imageUrl: null,
      idempotencyKey: "k1",
    });
    expect(result.kind).toBe("permanent");
    expect(result.kind === "permanent" && result.tokenInvalid).toBe(true);
  });
  it("a forced 500 is transient and retryable", async () => {
    vi.stubGlobal("fetch", fetchJson(500, {}));
    const result = await getAdapter("telegram")!.publish({
      text: "hello",
      imageUrl: null,
      idempotencyKey: "k1",
    });
    expect(result.kind).toBe("transient");
  });
  it("a 429 is transient and carries Telegram's retry_after", async () => {
    vi.stubGlobal("fetch", fetchJson(429, { parameters: { retry_after: 37 } }));
    const result = await getAdapter("telegram")!.publish({
      text: "hello",
      imageUrl: null,
      idempotencyKey: "k1",
    });
    expect(result.kind).toBe("transient");
    expect(result.kind === "transient" && result.retryAfterSec).toBe(37);
  });
  it("a network failure is transient", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("fetch failed")));
    const result = await getAdapter("telegram")!.publish({
      text: "hello",
      imageUrl: null,
      idempotencyKey: "k1",
    });
    expect(result.kind).toBe("transient");
  });
  it("a channel the bot was removed from is permanent but the token itself is still valid", async () => {
    vi.stubGlobal(
      "fetch",
      fetchJson(403, { ok: false, description: "Forbidden: bot is not a member" }),
    );
    const result = await getAdapter("telegram")!.publish({
      text: "hello",
      imageUrl: null,
      idempotencyKey: "k1",
    });
    expect(result.kind).toBe("permanent");
    expect(result.kind === "permanent" && result.tokenInvalid).toBe(false);
  });
});

describe("Discord adapter failure handling", () => {
  it("a deleted/invalid webhook is permanent and flags the token as invalid (no retry)", async () => {
    vi.stubGlobal("fetch", fetchJson(404, { message: "Unknown Webhook" }));
    const result = await getAdapter("discord")!.publish({
      text: "hello",
      imageUrl: null,
      idempotencyKey: "k1",
    });
    expect(result.kind).toBe("permanent");
    expect(result.kind === "permanent" && result.tokenInvalid).toBe(true);
  });
  it("a forced 500 is transient and retryable", async () => {
    vi.stubGlobal("fetch", fetchJson(500, {}));
    const result = await getAdapter("discord")!.publish({
      text: "hello",
      imageUrl: null,
      idempotencyKey: "k1",
    });
    expect(result.kind).toBe("transient");
  });
  it("a 429 is transient and carries Discord's retry_after", async () => {
    vi.stubGlobal("fetch", fetchJson(429, { retry_after: 12.5 }));
    const result = await getAdapter("discord")!.publish({
      text: "hello",
      imageUrl: null,
      idempotencyKey: "k1",
    });
    expect(result.kind).toBe("transient");
    expect(result.kind === "transient" && result.retryAfterSec).toBe(13);
  });
  it("a successful send returns the message id as the external id", async () => {
    vi.stubGlobal("fetch", fetchJson(200, { id: "999888777" }));
    const result = await getAdapter("discord")!.publish({
      text: "hello",
      imageUrl: null,
      idempotencyKey: "k1",
    });
    expect(result.kind).toBe("ok");
    expect(result.kind === "ok" && result.externalId).toBe("999888777");
  });
});

describe("Telegram connection check distinguishes why it cannot post", () => {
  it("connected: token valid, channel found, bot is an administrator there", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        json: () => Promise.resolve({ ok: true, result: { id: 42 } }),
      })
      .mockResolvedValueOnce({
        status: 200,
        json: () => Promise.resolve({ ok: true, result: { title: "My Channel" } }),
      })
      .mockResolvedValueOnce({
        status: 200,
        json: () => Promise.resolve({ ok: true, result: { status: "administrator" } }),
      });
    vi.stubGlobal("fetch", fetchMock);
    const result = await getAdapter("telegram")!.check();
    expect(result.state).toBe("connected");
  });

  it('not_admin: the bot can see the channel but is only a "member", so it cannot post', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        json: () => Promise.resolve({ ok: true, result: { id: 42 } }),
      })
      .mockResolvedValueOnce({
        status: 200,
        json: () => Promise.resolve({ ok: true, result: { title: "My Channel" } }),
      })
      .mockResolvedValueOnce({
        status: 200,
        json: () => Promise.resolve({ ok: true, result: { status: "member" } }),
      });
    vi.stubGlobal("fetch", fetchMock);
    const result = await getAdapter("telegram")!.check();
    expect(result.state).toBe("not_admin");
  });

  it("chat_not_found: the token works but the saved channel id/username does not resolve", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        json: () => Promise.resolve({ ok: true, result: { id: 42 } }),
      })
      .mockResolvedValueOnce({
        status: 400,
        json: () => Promise.resolve({ ok: false, description: "Bad Request: chat not found" }),
      });
    vi.stubGlobal("fetch", fetchMock);
    const result = await getAdapter("telegram")!.check();
    expect(result.state).toBe("chat_not_found");
  });

  it("token_invalid: the bot token itself is rejected before the channel is even looked up", async () => {
    vi.stubGlobal("fetch", fetchJson(401, { ok: false, description: "Unauthorized" }));
    const result = await getAdapter("telegram")!.check();
    expect(result.state).toBe("token_invalid");
  });
});

describe("Discord connection check", () => {
  it("connected: the webhook GET resolves", async () => {
    vi.stubGlobal("fetch", fetchJson(200, { name: "ops-bot" }));
    const result = await getAdapter("discord")!.check();
    expect(result.state).toBe("connected");
  });
  it("token_invalid: the webhook was deleted", async () => {
    vi.stubGlobal("fetch", fetchJson(404, { message: "Unknown Webhook" }));
    const result = await getAdapter("discord")!.check();
    expect(result.state).toBe("token_invalid");
  });
});

describe("sendTestMessage never touches the posts table", () => {
  it("sends a clearly-labelled test message and returns the delivered id", async () => {
    vi.stubGlobal("fetch", fetchJson(200, { ok: true, result: { message_id: 321 } }));
    const result = await sendTestMessage("telegram");
    expect(result.ok).toBe(true);
    expect(result.ok && result.externalId).toBe("321");
  });

  it("refuses to send when the channel has no keys configured yet", async () => {
    delete process.env["DISCORD_WEBHOOK_URL"];
    const result = await sendTestMessage("discord");
    expect(result.ok).toBe(false);
  });

  it("refuses an unknown channel", async () => {
    const result = await sendTestMessage("instagram");
    expect(result.ok).toBe(false);
  });
});
