import { createWorkflow } from "@lovable.dev/workflows-sdk";
import { z } from "zod";
import { publishAttempt } from "@/lib/publish.server";
import { findRecoverable, recoverStuckPost } from "@/lib/sweep.server";

export const publishSweep = createWorkflow({
  id: "publish-sweep",
  version: "v1",
  description:
    "Every 5 minutes, finds posts the per-post publish job may have missed or lost, and recovers them the same safe way a normal, on-time run would.",
  output: z.object({ overdue: z.number(), stuck: z.number() }),
}).handler(async (ctx) => {
  const found = await ctx.step("find-recoverable", () => findRecoverable(), {
    meta: {
      title: "Find missed and stuck posts",
      description: `Reads two kinds of posts that should not exist if every per-post job ran on time.
- Still "scheduled" more than 2 minutes after their time: that post's own background job never fired, or was lost.
- Still "publishing" with its own claim deadline passed: something crashed mid-send before it could finish or schedule a retry.
- Changes nothing by itself.`,
    },
  });

  await Promise.all(
    found.overdue.map((post) =>
      ctx.step(`publish-${post.id}`, () => publishAttempt(post.id, Date.parse(post.scheduledAt)), {
        meta: {
          title: "Publish a missed post",
          description: `Publishes one overdue post through the exact same atomic claim, brand check and adapter call a normal, on-time run uses.
- Skips it instead if it was rescheduled, rejected or edited since this check started.
- Never sends it again if it already has a delivered message ID.`,
          group: { id: "sweep-overdue", label: "Overdue posts" },
        },
      }),
    ),
  );

  await Promise.all(
    found.stuck.map((post) =>
      ctx.step(
        `recover-${post.id}`,
        () => recoverStuckPost(post.id, post.externalId, post.attemptCount, post.topicId),
        {
          meta: {
            title: "Recover a stuck post",
            description: `Fixes one post stuck "publishing" past its own claim deadline, with no further progress.
- Already has a delivered message ID: marks it published. Never sent again.
- No delivered message ID and attempts remain: hands it back to "scheduled" right away, counted as one more attempt, so this sweep or a live run can try again.
- No delivered message ID and attempts are used up: marks it failed and raises an alert, the same as a normal run giving up.`,
            group: { id: "sweep-stuck", label: "Stuck posts" },
          },
        },
      ),
    ),
  );

  return { overdue: found.overdue.length, stuck: found.stuck.length };
});
