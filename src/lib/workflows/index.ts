import { daily, defineSchedule, registerWorkflows } from "@lovable.dev/workflows-sdk";
import { dailyCheckup } from "./daily-checkup";
import { publishPost } from "./publish-post";

const dailyCheckupSchedule = defineSchedule({
  id: "daily-checkup",
  workflow: dailyCheckup,
  cadence: daily({ at: [7] }),
  timeZone: "Asia/Kolkata",
  input: undefined,
  overlapPolicy: "skip",
});

export default registerWorkflows({ workflows: [publishPost, dailyCheckup], triggers: [dailyCheckupSchedule] });
