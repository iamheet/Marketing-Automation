import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_ATTEMPTS } from "@/lib/brand";
import { getAdapter } from "@/lib/channels.server";
import { createAlert, loadPost, runCheck } from "@/lib/db.server";
import { publishAttempt } from "@/lib/publish.server";
import { findRecoverable, recoverStuckPost } from "@/lib/sweep.server";

// A tiny in-memory stand-in for the one Supabase table these tests touch ("posts"), plus a
// no-op for every other table (topics, alerts, channel_status, post_events) — just enough to
// exercise publishAttempt's and the sweep's real SQL-shaped filters without a live database.
const state = vi.hoisted(() => ({ posts: {} as Record<string, Record<string, unknown>> }));

function postsBuilder(op: "select" | "update", payload?: Record<string, unknown>) {
  const filters: ((row: Record<string, unknown>) => boolean)[] = [];
  const api: Record<string, unknown> = {
    eq: (col: string, val: unknown) => {
      filters.push((r) => r[col] === val);
      return api;
    },
    lte: (col: string, val: unknown) => {
      filters.push((r) => r[col] != null && (r[col] as string) <= (val as string));
      return api;
    },
    not: (col: string, _op: string, val: unknown) => {
      filters.push((r) => (val === null ? r[col] != null : r[col] !== val));
      return api;
    },
    select: () => api,
    then: (resolve: (v: { data: unknown; error: null }) => void) => {
      const rows = Object.values(state.posts).filter((r) => filters.every((f) => f(r)));
      if (op === "update" && payload) for (const r of rows) Object.assign(r, payload);
      resolve({ data: rows.map((r) => ({ ...r })), error: null });
    },
  };
  return api;
}
function noopTable() {
  const api: Record<string, unknown> = {
    eq: () => api,
    lte: () => api,
    not: () => api,
    select: () => api,
    update: () => api,
    upsert: () => Promise.resolve({ data: null, error: null }),
    then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
      resolve({ data: [], error: null }),
  };
  return api;
}

vi.mock("@/lib/db.server", () => ({
  db: {
    from: (table: string) => {
      if (table !== "posts") return noopTable();
      return {
        select: () => postsBuilder("select"),
        update: (payload: Record<string, unknown>) => postsBuilder("update", payload),
      };
    },
  },
  loadPost: vi.fn(),
  logEvent: vi.fn(),
  createAlert: vi.fn(),
  runCheck: vi.fn(),
  blockReason: vi.fn(() => "blocked"),
  asJson: (v: unknown) => v,
}));
vi.mock("@/lib/channels.server", () => ({ getAdapter: vi.fn() }));

function resetPosts(rows: Record<string, unknown>[]) {
  state.posts = {};
  for (const r of rows) state.posts[r["id"] as string] = { ...r };
}
const fullPost = (overrides: Record<string, unknown>) => ({
  id: "p1",
  status: "publishing",
  channel: "telegram",
  body: "Crunchy ragi chips for the desk drawer.",
  subject: null,
  hashtags: [],
  image_url: null,
  external_id: null,
  attempt_count: 0,
  idempotency_key: "idem-1",
  topic_id: "t1",
  published_at: null,
  scheduled_at: null,
  topic: { code: "T07", topic: "The 4pm desk slump", pillar: "Snack moments" },
  ...overrides,
});
const workingAdapter = (publishResult: Record<string, unknown>) => ({
  channel: "telegram",
  label: "Telegram",
  isConfigured: () => true,
  check: async () => ({ state: "connected", detail: "" }),
  publish: async () => publishResult,
});

beforeEach(() => {
  vi.clearAllMocks();
  state.posts = {};
});

describe("publishAttempt: a stale job does nothing (point 1)", () => {
  const dueAt = Date.parse("2026-01-01T10:00:00.000Z");

  it("skips a post that was rescheduled to a different time", async () => {
    resetPosts([{ id: "p1", status: "scheduled", scheduled_at: "2026-01-01T11:00:00.000Z" }]);
    const result = await publishAttempt("p1", dueAt);
    expect(result.outcome).toBe("skipped");
    expect(state.posts["p1"]?.["status"]).toBe("scheduled");
    expect(loadPost).not.toHaveBeenCalled();
  });

  it("skips a post that was edited back to needs_review at the same scheduled time", async () => {
    resetPosts([{ id: "p1", status: "needs_review", scheduled_at: new Date(dueAt).toISOString() }]);
    const result = await publishAttempt("p1", dueAt);
    expect(result.outcome).toBe("skipped");
    expect(state.posts["p1"]?.["status"]).toBe("needs_review");
  });

  it("skips a post that was rejected to draft", async () => {
    resetPosts([{ id: "p1", status: "draft", scheduled_at: new Date(dueAt).toISOString() }]);
    const result = await publishAttempt("p1", dueAt);
    expect(result.outcome).toBe("skipped");
    expect(state.posts["p1"]?.["status"]).toBe("draft");
  });

  it("still claims and publishes a post that is genuinely due and untouched", async () => {
    const scheduledAt = new Date(dueAt).toISOString();
    resetPosts([{ id: "p1", status: "scheduled", scheduled_at: scheduledAt }]);
    vi.mocked(loadPost).mockResolvedValue(fullPost({ scheduled_at: scheduledAt }) as never);
    vi.mocked(runCheck).mockResolvedValue({ ok: true, violations: [] });
    vi.mocked(getAdapter).mockReturnValue(
      workingAdapter({ kind: "ok", externalId: "999" }) as never,
    );

    const result = await publishAttempt("p1", dueAt);
    expect(result.outcome).toBe("published");
    expect(state.posts["p1"]?.["status"]).toBe("published");
    expect(state.posts["p1"]?.["external_id"]).toBe("999");
  });
});

describe("publishAttempt: ambiguous timeout (point 4)", () => {
  it("fails without retrying and raises its own alert type when the request may have already gone out", async () => {
    const dueAt = Date.parse("2026-01-01T10:00:00.000Z");
    const scheduledAt = new Date(dueAt).toISOString();
    resetPosts([{ id: "p1", status: "scheduled", scheduled_at: scheduledAt }]);
    vi.mocked(loadPost).mockResolvedValue(fullPost({ scheduled_at: scheduledAt }) as never);
    vi.mocked(runCheck).mockResolvedValue({ ok: true, violations: [] });
    vi.mocked(getAdapter).mockReturnValue(
      workingAdapter({
        kind: "unknown",
        reason: "Telegram did not answer in time, so the post may or may not have gone out.",
      }) as never,
    );

    const result = await publishAttempt("p1", dueAt);
    expect(result.outcome).toBe("failed");
    expect(state.posts["p1"]?.["status"]).toBe("failed");
    expect(createAlert).toHaveBeenCalledWith("publish_ambiguous", expect.any(String), "p1");
  });
});

describe("findRecoverable (points 2 and 3)", () => {
  it("finds a scheduled post more than 2 minutes overdue, but not one that is only just due or not due yet", async () => {
    resetPosts([
      {
        id: "overdue",
        status: "scheduled",
        scheduled_at: new Date(Date.now() - 3 * 60_000).toISOString(),
      },
      {
        id: "barely-due",
        status: "scheduled",
        scheduled_at: new Date(Date.now() - 60_000).toISOString(),
      },
      {
        id: "future",
        status: "scheduled",
        scheduled_at: new Date(Date.now() + 60_000).toISOString(),
      },
    ]);
    const { overdue } = await findRecoverable();
    expect(overdue.map((o) => o.id)).toEqual(["overdue"]);
  });

  it("finds a publishing post whose own claim deadline passed, but not one still legitimately claimed or retrying", async () => {
    resetPosts([
      {
        id: "stuck",
        status: "publishing",
        next_attempt_at: new Date(Date.now() - 2 * 60_000).toISOString(),
        external_id: null,
        attempt_count: 1,
        topic_id: "t1",
      },
      {
        id: "just-claimed",
        status: "publishing",
        next_attempt_at: new Date(Date.now() + 4 * 60_000).toISOString(),
        external_id: null,
        attempt_count: 0,
        topic_id: "t1",
      },
      {
        id: "retrying",
        status: "publishing",
        next_attempt_at: new Date(Date.now() + 10 * 60_000).toISOString(),
        external_id: null,
        attempt_count: 1,
        topic_id: "t1",
      },
    ]);
    const { stuck } = await findRecoverable();
    expect(stuck.map((s) => s.id)).toEqual(["stuck"]);
  });
});

describe("recoverStuckPost (point 3)", () => {
  it("marks published and never touches the channel again when a delivered message id already exists", async () => {
    resetPosts([
      { id: "p1", status: "publishing", external_id: "555", topic_id: "t1", attempt_count: 1 },
    ]);
    const outcome = await recoverStuckPost("p1", "555", 1, "t1");
    expect(outcome).toBe("published");
    expect(state.posts["p1"]?.["status"]).toBe("published");
    expect(getAdapter).not.toHaveBeenCalled();
  });

  it("resets to scheduled and counts it as an attempt when there is no message id and attempts remain", async () => {
    resetPosts([
      { id: "p1", status: "publishing", external_id: null, topic_id: "t1", attempt_count: 1 },
    ]);
    const outcome = await recoverStuckPost("p1", null, 1, "t1");
    expect(outcome).toBe("reset");
    expect(state.posts["p1"]?.["status"]).toBe("scheduled");
    expect(state.posts["p1"]?.["attempt_count"]).toBe(2);
  });

  it("gives up and marks failed once the attempt limit is reached, instead of resetting forever", async () => {
    resetPosts([
      {
        id: "p1",
        status: "publishing",
        external_id: null,
        topic_id: "t1",
        attempt_count: MAX_ATTEMPTS - 1,
      },
    ]);
    const outcome = await recoverStuckPost("p1", null, MAX_ATTEMPTS - 1, "t1");
    expect(outcome).toBe("failed");
    expect(state.posts["p1"]?.["status"]).toBe("failed");
  });

  it("does nothing if the post already moved on, such as the real job finishing first", async () => {
    resetPosts([
      { id: "p1", status: "published", external_id: "555", topic_id: "t1", attempt_count: 1 },
    ]);
    const outcome = await recoverStuckPost("p1", "555", 1, "t1");
    expect(outcome).toBe("skipped");
  });
});
