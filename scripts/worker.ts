// The always-on background worker: polls publishDue() on an interval, forever, until asked to
// stop. Run with `npm run worker` locally, or as the "worker" service in docker-compose/on the
// EC2 box. One process; no separate per-post or per-schedule job of any kind.
import { publishDue, runDailyCheckupIfDue, syncMetrics } from "@/lib/worker.server";

const INTERVAL_MS = Number(process.env["WORKER_INTERVAL_MS"] ?? 60_000);

let stopping = false;
const stop = (signal: string) => {
  console.log(`[worker] received ${signal}, stopping after this tick`);
  stopping = true;
};
process.on("SIGTERM", () => stop("SIGTERM"));
process.on("SIGINT", () => stop("SIGINT"));

async function tick(): Promise<void> {
  try {
    const result = await publishDue();
    if (!result.skipped && (result.claimed || result.retried || result.recovered)) {
      console.log(
        `[worker] claimed=${result.claimed} retried=${result.retried} recovered=${result.recovered}`,
      );
    }
  } catch (error) {
    console.error("[worker] publishDue failed, will retry next tick", error);
  }
  try {
    const ran = await runDailyCheckupIfDue();
    if (ran) console.log("[worker] daily checkup ran");
  } catch (error) {
    console.error("[worker] daily checkup failed, will retry next tick", error);
  }
  try {
    await syncMetrics();
  } catch (error) {
    console.error("[worker] metrics sync failed, will retry next tick", error);
  }
}

console.log(`[worker] starting, polling every ${INTERVAL_MS}ms`);
while (!stopping) {
  await tick();
  if (!stopping) await new Promise((resolve) => setTimeout(resolve, INTERVAL_MS));
}
console.log("[worker] stopped");
