// Safety net for the publish job: finds posts whose scheduled run never fired (or was lost by
// the workflow engine) and posts stuck mid-publish, and recovers both the same safe way a normal,
// on-time run would — never by publishing or finishing a post outside that one shared path.
import { MAX_ATTEMPTS } from "@/lib/brand";
import { createAlert, db, logEvent } from "@/lib/db.server";

// A "scheduled" post whose job should already have fired. 2 minutes gives the real job room to
// run first, so the sweep only ever picks up a post the job actually missed.
const OVERDUE_MS = 2 * 60_000;
// Matches publish.server.ts's CLAIM_TIMEOUT_MS: a "publishing" post is stuck once the deadline its
// own claim set for itself (next_attempt_at) has passed, plus a short grace period against clock
// and scheduling jitter between this sweep and the worker's own poll timing. Exported so
// worker.server.ts's ordinary-retry query can stop exactly where this sweep's stuck-detection
// starts, instead of the two overlapping or leaving a gap.
export const STUCK_GRACE_MS = 60_000;

export type OverdueRow = { id: string; scheduledAt: string };
export type StuckRow = {
  id: string;
  externalId: string | null;
  attemptCount: number;
  topicId: string;
};

/** Reads the two kinds of posts that should not exist if every run went normally. A pure read: it changes nothing. */
export async function findRecoverable(): Promise<{ overdue: OverdueRow[]; stuck: StuckRow[] }> {
  const now = Date.now();
  const { data: overdueData, error: overdueError } = await db
    .from("posts")
    .select("id, scheduled_at")
    .eq("status", "scheduled")
    .not("scheduled_at", "is", null)
    .lte("scheduled_at", new Date(now - OVERDUE_MS).toISOString());
  if (overdueError) throw new Error(overdueError.message);

  const { data: stuckData, error: stuckError } = await db
    .from("posts")
    .select("id, external_id, attempt_count, topic_id")
    .eq("status", "publishing")
    .not("next_attempt_at", "is", null)
    .lte("next_attempt_at", new Date(now - STUCK_GRACE_MS).toISOString());
  if (stuckError) throw new Error(stuckError.message);

  return {
    // .toISOString(), not the raw value: the Postgres driver hands back scheduled_at as a Date,
    // not a string, and a caller that later does Date.parse(scheduledAt) on a Date silently
    // stringifies it first and rounds to the whole second — exactly the millisecond publishAttempt
    // needs to match for its claim to succeed. Normalizing here keeps OverdueRow's declared
    // `string` type true, and every caller correct without each one having to know this.
    overdue: (overdueData ?? []).flatMap((r) =>
      r.scheduled_at ? [{ id: r.id, scheduledAt: new Date(r.scheduled_at).toISOString() }] : [],
    ),
    stuck: (stuckData ?? []).map((r) => ({
      id: r.id,
      externalId: r.external_id,
      attemptCount: r.attempt_count,
      topicId: r.topic_id,
    })),
  };
}

/**
 * Recovers one post stuck "publishing" with its own claim deadline passed. Every branch re-checks
 * `status = 'publishing'` in the same statement that changes it, so a post the real job finishes
 * (or that a concurrent sweep item already recovered) an instant before this runs is left alone
 * instead of being touched twice.
 */
export async function recoverStuckPost(
  postId: string,
  externalId: string | null,
  attemptCount: number,
  topicId: string,
): Promise<"published" | "reset" | "failed" | "skipped"> {
  if (externalId) {
    const { data, error } = await db
      .from("posts")
      .update({
        status: "published",
        published_at: new Date().toISOString(),
        next_attempt_at: null,
      })
      .eq("id", postId)
      .eq("status", "publishing")
      .select("id");
    if (error) throw new Error(error.message);
    if ((data ?? []).length === 0) return "skipped";
    await db.from("topics").update({ status: "published" }).eq("id", topicId);
    await logEvent(
      postId,
      "published",
      'Recovered by the safety-net sweep: it had already been delivered but was stuck as "publishing". Not sent again.',
    );
    return "published";
  }

  if (attemptCount + 1 >= MAX_ATTEMPTS) {
    const { data, error } = await db
      .from("posts")
      .update({
        status: "failed",
        last_error:
          "Stuck mid-publish with no confirmed delivery, and already at the attempt limit.",
        next_attempt_at: null,
      })
      .eq("id", postId)
      .eq("status", "publishing")
      .select("id");
    if (error) throw new Error(error.message);
    if ((data ?? []).length === 0) return "skipped";
    await logEvent(
      postId,
      "failed",
      `Stuck mid-publish for more than 5 minutes with no confirmed delivery, and already used all ${MAX_ATTEMPTS} attempts. The safety-net sweep marked it failed instead of trying again.`,
    );
    await createAlert(
      "publish_failed",
      "A post got stuck mid-publish and had already used all its attempts. The safety-net sweep marked it failed.",
      postId,
    );
    return "failed";
  }

  const { data, error } = await db
    .from("posts")
    .update({
      status: "scheduled",
      scheduled_at: new Date().toISOString(),
      attempt_count: attemptCount + 1,
      next_attempt_at: null,
    })
    .eq("id", postId)
    .eq("status", "publishing")
    .select("id");
  if (error) throw new Error(error.message);
  if ((data ?? []).length === 0) return "skipped";
  await logEvent(
    postId,
    "stuck_recovered",
    'Recovered by the safety-net sweep: stuck "publishing" for more than 5 minutes with no confirmed delivery. Reset to "scheduled" now and counted as one attempt.',
  );
  await createAlert(
    "publish_stuck",
    "A post was stuck mid-publish for more than 5 minutes and has been reset to try again.",
    postId,
  );
  return "reset";
}
