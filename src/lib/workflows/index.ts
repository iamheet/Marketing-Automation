import { daily, defineSchedule, every, registerWorkflows } from "@lovable.dev/workflows-sdk";
import { dailyCheckup } from "./daily-checkup";
import { publishPost } from "./publish-post";
import { publishSweep } from "./publish-sweep";

const dailyCheckupSchedule = defineSchedule({
  id: "daily-checkup",
  workflow: dailyCheckup,
  cadence: daily({ at: [7] }),
  timeZone: "Asia/Kolkata",
  input: {},
  overlapPolicy: "skip",
});

// The shortest interval the platform's scheduler offers (schedules.md): a safety net for the
// per-post publish job, not its primary path, so every 5 minutes is close enough to "1-5 minutes".
const publishSweepSchedule = defineSchedule({
  id: "publish-sweep",
  workflow: publishSweep,
  cadence: every({ minutes: 5 }),
  timeZone: "Asia/Kolkata",
  input: {},
  overlapPolicy: "skip",
});

export default registerWorkflows({
  workflows: [publishPost, dailyCheckup, publishSweep],
  triggers: [dailyCheckupSchedule, publishSweepSchedule],
});
