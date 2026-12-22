import { describe, expect, it, vi } from "vitest";
import { signUp } from "@/lib/auth.server";
import { env } from "@/lib/credentials.server";

const state = vi.hoisted(() => ({
  users: 0,
  inserts: 0,
  keys: [] as { key: string; value: string }[],
  error: null as { message: string } | null,
}));

vi.mock("@/integrations/postgres/client.server", () => {
  const tx = (strings: TemplateStringsArray) => {
    const query = strings.join("");
    if (query.includes("insert")) state.inserts++;
    return Promise.resolve(query.includes("count(*)") ? [{ count: state.users }] : [{ id: "u1" }]);
  };
  return {
    rawSql: () => Object.assign(tx, { begin: (run: (t: typeof tx) => unknown) => run(tx) }),
    pgAdmin: {
      from: () => ({
        select: () => Promise.resolve({ data: state.keys, error: state.error }),
      }),
    },
  };
});

describe("public sign-up", () => {
  it("is refused once any account exists, and writes nothing", async () => {
    state.users = 1;
    const result = await signUp("stranger@example.test", "", "long-enough-password");
    expect(result.ok).toBe(false);
    expect(state.inserts).toBe(0);
  });
});

describe("channel keys", () => {
  it("picks up a key saved by another process without a restart", async () => {
    state.keys = [{ key: "TELEGRAM_CHAT_ID", value: "@old" }];
    expect(await env("TELEGRAM_CHAT_ID")).toBe("@old");
    state.keys = [{ key: "TELEGRAM_CHAT_ID", value: "@new" }];
    expect(await env("TELEGRAM_CHAT_ID")).toBe("@new");
  });
  it("fails rather than falling back to .env when the read fails", async () => {
    state.error = { message: "connection lost" };
    await expect(env("TELEGRAM_CHAT_ID")).rejects.toThrow("Could not read channel keys");
    state.error = null;
  });
});
