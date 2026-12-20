import { createWorkflow } from "@lovable.dev/workflows-sdk";
import { z } from "zod";
import { publishAttempt } from "@/lib/publish.server";

export const publishPost = createWorkflow({
  id: "publish-post",
  version: "v1",
  description: "Waits until a post's scheduled time, then publishes it to its channel and retries if the channel is briefly down.",
  input: z.object({ postId: z.string(), dueAt: z.number() }),
  output: z.object({ outcome: z.string() }),
}).handler(async (ctx) => {
  await ctx.sleepUntil(ctx.input.dueAt, {
    id: "wait-until-due",
    meta: { description: "Waits until the date and time the post was scheduled for." },
  });

  let result = await ctx.step("attempt-1", () => publishAttempt(ctx.input.postId, ctx.input.dueAt), {
    meta: {
      title: "Publish the post",
      description: `Sends the post to its channel (Telegram or Discord) if it is still scheduled for this time.
- Skips the post if it was rescheduled, rejected or already taken by another run.
- Runs the brand check again first; a post that fails is blocked and raises an alert.
- A bad token, missing channel or refused message marks the post failed at once and raises an alert.
- Never sends a post that already has a delivered message ID.`,
    },
  });

  if (result.retryInMs > 0) {
    await ctx.sleep(result.retryInMs, {
      id: "backoff-1",
      meta: {
        description: "Waits 1 minute, or longer if the channel asked for it.",
        branches: [{ id: "retry-1", description: "The first attempt hit a temporary problem" }],
      },
    });
    result = await ctx.step("attempt-2", () => publishAttempt(ctx.input.postId, ctx.input.dueAt), {
      meta: {
        title: "Publish again (2nd try)",
        description: "Tries to send the post again after a temporary problem such as a network error or the channel asking us to slow down.",
        branches: [{ id: "retry-1", description: "The first attempt hit a temporary problem" }],
      },
    });
  }

  if (result.retryInMs > 0) {
    await ctx.sleep(result.retryInMs, {
      id: "backoff-2",
      meta: {
        description: "Waits 5 minutes, or longer if the channel asked for it.",
        branches: [{ id: "retry-2", description: "The second attempt hit a temporary problem" }],
      },
    });
    result = await ctx.step("attempt-3", () => publishAttempt(ctx.input.postId, ctx.input.dueAt), {
      meta: {
        title: "Publish again (3rd try)",
        description: "Tries to send the post a third time after another temporary problem.",
        branches: [{ id: "retry-2", description: "The second attempt hit a temporary problem" }],
      },
    });
  }

  if (result.retryInMs > 0) {
    await ctx.sleep(result.retryInMs, {
      id: "backoff-3",
      meta: {
        description: "Waits 15 minutes, or longer if the channel asked for it.",
        branches: [{ id: "retry-3", description: "The third attempt hit a temporary problem" }],
      },
    });
    result = await ctx.step("attempt-4", () => publishAttempt(ctx.input.postId, ctx.input.dueAt), {
      meta: {
        title: "Publish again (last try)",
        description: "Tries to send the post a fourth and last time. If this also fails, the post is marked failed and an alert is raised.",
        branches: [{ id: "retry-3", description: "The third attempt hit a temporary problem" }],
      },
    });
  }

  return { outcome: result.outcome };
});
