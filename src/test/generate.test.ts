import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aiErrorMessage, draftWithAI } from "@/lib/generate.server";

// Exercises the swappable AI provider layer end to end through the "openai-compatible" route
// (the one new provider added in this change), with a stubbed global fetch — no real NVIDIA NIM,
// OpenRouter, Anthropic or Gemini call. Same mocking style as channels.test.ts.
const envBackup = { ...process.env };
beforeEach(() => {
  process.env["AI_PROVIDER"] = "openai-compatible";
  process.env["AI_BASE_URL"] = "https://example.test/v1";
  process.env["AI_MODEL"] = "test-model";
  process.env["AI_API_KEY"] = "test-key";
});
afterEach(() => {
  process.env = { ...envBackup };
  vi.unstubAllGlobals();
});

const input = {
  channel: "telegram" as const,
  topic: "What exactly is a millet",
  pillar: "Millet 101",
  pillarDescription: "Education about millets",
  products: [
    {
      sku: "RC01",
      name: "Ragi Chips",
      price_inr: 99,
      pack_size: "100g",
      key_facts: "Baked, not fried",
      sweetened_with: "jaggery",
    },
  ],
};

const chatCompletion = (content: string) => ({
  status: 200,
  ok: true,
  json: () => Promise.resolve({ choices: [{ message: { content } }] }),
});
const rateLimited = () => ({ status: 429, ok: false, json: () => Promise.resolve({}) });

describe("draftWithAI (openai-compatible provider, mocked)", () => {
  it("returns a Draft when the model's first response already matches the schema", async () => {
    const valid = JSON.stringify({
      subject: "",
      body: "Millets were grandma's snack.",
      hashtags: ["millets"],
    });
    const fetchMock = vi.fn().mockResolvedValue(chatCompletion(valid));
    vi.stubGlobal("fetch", fetchMock);

    const draft = await draftWithAI(input);
    expect(draft.body).toBe("Millets were grandma's snack.");
    expect(draft.hashtags).toEqual(["millets"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries once, with the validation error in the prompt, when the first response is invalid", async () => {
    const invalid = JSON.stringify({ subject: "", body: "ok" }); // missing hashtags
    const valid = JSON.stringify({ subject: "", body: "Fixed draft.", hashtags: ["snacks"] });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(chatCompletion(invalid))
      .mockResolvedValueOnce(chatCompletion(valid));
    vi.stubGlobal("fetch", fetchMock);

    const draft = await draftWithAI(input);
    expect(draft.body).toBe("Fixed draft.");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondCallBody = JSON.parse(fetchMock.mock.calls[1]![1].body as string);
    const secondUserMessage = secondCallBody.messages[1].content as string;
    expect(secondUserMessage).toContain("did not match the required JSON schema");
    expect(secondUserMessage).toContain("hashtags");
  });

  it("fails with the generic message when the response is invalid twice in a row", async () => {
    const invalid = JSON.stringify({ subject: "", body: "ok" });
    const fetchMock = vi.fn().mockResolvedValue(chatCompletion(invalid));
    vi.stubGlobal("fetch", fetchMock);

    await expect(draftWithAI(input)).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("transparently retries a single 429 within one attempt and still succeeds", async () => {
    const valid = JSON.stringify({ subject: "", body: "Recovered after a 429.", hashtags: [] });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(rateLimited())
      .mockResolvedValueOnce(chatCompletion(valid));
    vi.stubGlobal("fetch", fetchMock);

    const draft = await draftWithAI(input);
    expect(draft.body).toBe("Recovered after a 429.");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('maps a 429 that persists through the backoff retry to "AI writer is busy"', async () => {
    const fetchMock = vi.fn().mockResolvedValue(rateLimited());
    vi.stubGlobal("fetch", fetchMock);

    let caught: unknown;
    try {
      await draftWithAI(input);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeDefined();
    expect(aiErrorMessage(caught)).toBe("The AI writer is busy. Try again in a minute.");
  });

  it("never puts the API key in a thrown error's message", async () => {
    const fetchMock = vi.fn().mockResolvedValue(rateLimited());
    vi.stubGlobal("fetch", fetchMock);

    let caught: unknown;
    try {
      await draftWithAI(input);
    } catch (error) {
      caught = error;
    }
    expect(String(caught)).not.toContain("test-key");
  });
});
