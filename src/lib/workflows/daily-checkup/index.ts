import { createWorkflow } from "@lovable.dev/workflows-sdk";
import { z } from "zod";
import { refreshMetrics, runChannelChecks } from "@/lib/channel-checks.server";

async function checkChannelsStep() {
  const result = await runChannelChecks();
  return { states: result.channels.map((c) => `${c.channel}:${c.state}`) };
}

export const dailyCheckup = createWorkflow({
  id: "daily-checkup",
  version: "v1",
  description: "Once a day, checks that Telegram and Discord are still connected and reads the numbers the channels make available.",
  output: z.object({ updated: z.number() }),
}).handler(async (ctx) => {
  await ctx.step("check-channels", () => checkChannelsStep(), {
    meta: {
      title: "Check channel connections",
      description: `Asks Telegram and Discord whether the saved keys still work.
- Raises an alert, and messages the founder on Telegram if an alert chat is set, when a key has stopped working.
- Clears the channel alert when the connection works again.`,
    },
  });
  const metrics = await ctx.step("fetch-metrics", () => refreshMetrics(), {
    meta: {
      title: "Read channel numbers",
      description: `Reads reaction counts for the 40 most recent Discord posts.
- Only works when a Discord bot token has been added; otherwise it reads nothing.
- Telegram does not share view counts with bots, so nothing is read from Telegram.
- Never changes numbers that were entered by hand.`,
    },
  });
  return { updated: metrics.updated };
});
