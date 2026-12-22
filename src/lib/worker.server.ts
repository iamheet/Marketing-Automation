// The only path that publishes a post, retries it on backoff, or recovers one stuck mid-publish.
// Replaces Lovable's per-post durable workflow entirely: there is no separate background job per
// post, just this one function, polled on an interval by scripts/worker.ts. A post becomes due the
// moment its row says so (status="scheduled", scheduled_at <= now) — nothing else has to "start"
// anything for that to happen.
import { rawSql } from "@/integrations/postgres/client.server";
import { db } from "@/lib/db.server";
import { refreshMetrics, runChannelChecks } from "@/lib/channel-checks.server";
import { publishAttempt } from "@/lib/publish.server";
import { findRecoverable, recoverStuckPost, STUCK_GRACE_MS } from "@/lib/sweep.server";
import { istDayKey } from "@/lib/time";

// Small buffer against clock skew between this process and the database, not a real grace
// period: unlike the old sweep's 2-minute OVERDUE_MS, there is no separate "real" job to give a
// head start to any more — this worker is the only path, so a post is due as soon as it is due.
const CLOCK_SKEW_MS = 5_000;

// Arbitrary, fixed key: guards against two overlapping ticks (a tick that runs long, or two
// worker containers briefly alive during a deploy) ever working the same posts at once. The
// per-post atomic claim in publishAttempt already makes that safe on its own; this just avoids
// doing (and logging) the same wasted work twice.
const WORKER_LOCK_KEY = 48217;

export type PublishDueResult =
  { skipped: true } | { skipped: false; claimed: number; retried: number; recovered: number };

export async function publishDue(): Promise<PublishDueResult> {
  const sql = rawSql();
  const conn = await sql.reserve();
  try {
    const [row] = await conn<
      { locked: boolean }[]
    >`select pg_try_advisory_lock(${WORKER_LOCK_KEY}) as locked`;
    if (!row?.locked) return { skipped: true };

    const now = Date.now();

    // 1) Freshly due posts: still "scheduled", and their time has arrived.
    const { data: dueRows, error: dueErr } = await db
      .from("posts")
      .select("id, scheduled_at")
      .eq("status", "scheduled")
      .not("scheduled_at", "is", null)
      .lte("scheduled_at", new Date(now + CLOCK_SKEW_MS).toISOString());
    if (dueErr) throw new Error(dueErr.message);
    for (const r of dueRows ?? []) {
      // The Postgres driver returns scheduled_at as a Date, not a string — Date.parse() on a
      // Date silently stringifies it first and rounds to the whole second, losing the exact
      // millisecond publishAttempt's claim matches on. new Date(x).getTime() is correct for
      // both a Date and a string, so it is the only form used here and below.
      if (r.scheduled_at) await publishAttempt(r.id, new Date(r.scheduled_at).getTime());
    }

    // 2) Ordinary retries whose backoff has elapsed: still "publishing", matching publishAttempt's
    // own re-claim condition. Bounded above by STUCK_GRACE_MS so this never fights over the same
    // row as the stuck-recovery step below — one post is only ever handled by one of the two.
    const { data: retryRows, error: retryErr } = await db
      .from("posts")
      .select("id, scheduled_at, next_attempt_at")
      .eq("status", "publishing")
      .not("next_attempt_at", "is", null)
      .not("scheduled_at", "is", null)
      .lte("next_attempt_at", new Date(now).toISOString())
      .gt("next_attempt_at", new Date(now - STUCK_GRACE_MS).toISOString());
    if (retryErr) throw new Error(retryErr.message);
    for (const r of retryRows ?? []) {
      if (r.scheduled_at) await publishAttempt(r.id, new Date(r.scheduled_at).getTime());
    }

    // 3) The safety net: anything still "scheduled" well past its time, or "publishing" well past
    // its own retry deadline, that neither of the two steps above caught — e.g. this worker was
    // down when a retry came due. Same recovery used when this was a 5-minute sweep; unchanged.
    const { overdue, stuck } = await findRecoverable();
    for (const r of overdue) await publishAttempt(r.id, new Date(r.scheduledAt).getTime());
    for (const r of stuck) await recoverStuckPost(r.id, r.externalId, r.attemptCount, r.topicId);

    return {
      skipped: false,
      claimed: dueRows?.length ?? 0,
      retried: retryRows?.length ?? 0,
      recovered: stuck.length,
    };
  } finally {
    await conn`select pg_advisory_unlock(${WORKER_LOCK_KEY})`;
    conn.release();
  }
}

let lastCheckupDay: string | null = null;
const CHECKUP_HOUR_IST = 7;

/** Runs the daily channel-connection check once per IST calendar day, the first tick at or after
 * 7am IST. A restart that happens to land in that hour again on the same day is harmless — it's
 * an idempotent read, never a post send. Metrics sync on every tick instead (see syncMetrics),
 * since Discord reaction counts are cheap to re-check and don't need to wait for the next day. */
export async function runDailyCheckupIfDue(now: Date = new Date()): Promise<boolean> {
  const istHour = new Date(now.getTime() + 5.5 * 60 * 60_000).getUTCHours();
  const today = istDayKey(now);
  if (istHour < CHECKUP_HOUR_IST || lastCheckupDay === today) return false;
  lastCheckupDay = today;
  await runChannelChecks();
  return true;
}

/** Discord reaction counts, re-pulled every tick. A no-op (and cheap) when no bot token is set. */
export async function syncMetrics(): Promise<void> {
  await refreshMetrics();
}
