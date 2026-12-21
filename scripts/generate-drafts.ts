// Generates a real draft for each of T01, T07, T13, T18 and T24 — one from each pillar — through
// whichever AI provider is configured (AI_PROVIDER/AI_API_KEY/etc., same as the app), runs the
// same deterministic guardrail the app runs before anything is ever approved, and prints both so
// they can be read and judged by eye. Nothing is written to the database.
//
// Usage: npm run generate-drafts [channel]   (channel defaults to telegram)
import { blockReason, db, loadProducts, runCheck } from "@/lib/db.server";
import { isChannel } from "@/lib/brand";
import { aiErrorMessage, draftWithAI } from "@/lib/generate.server";

const CODES = ["T01", "T07", "T13", "T18", "T24"];
const channelArg = process.argv[2] ?? "telegram";
if (!isChannel(channelArg)) {
  console.error(`Not a known channel: ${channelArg}`);
  process.exit(1);
}
const channel = channelArg;

async function main() {
  const { data: topics, error } = await db.from("topics").select("*").in("code", CODES);
  if (error) throw new Error(error.message);
  const products = await loadProducts();

  for (const code of CODES) {
    const topic = topics?.find((t) => t.code === code);
    console.log(`\n=== ${code} ===`);
    if (!topic) {
      console.log("(no topic with this code in the database)");
      continue;
    }
    const { data: pillar } = await db
      .from("pillars")
      .select("*")
      .eq("name", topic.pillar)
      .maybeSingle();
    console.log(`${topic.pillar} — ${topic.topic}`);
    console.log(`channel: ${channel}`);

    try {
      const draft = await draftWithAI({
        channel,
        topic: topic.topic,
        pillar: topic.pillar,
        pillarDescription: pillar?.description ?? "",
        products,
      });
      const check = await runCheck({
        id: null,
        channel,
        body: draft.body,
        subject: draft.subject || null,
        hashtags: draft.hashtags,
        pillar: topic.pillar,
        scheduledAt: new Date().toISOString(),
      });
      console.log("---");
      if (draft.subject) console.log(`Subject: ${draft.subject}`);
      console.log(draft.body);
      if (draft.hashtags.length) console.log(draft.hashtags.map((h) => `#${h}`).join(" "));
      console.log("---");
      console.log(check.ok ? "Guardrail: PASS" : `Guardrail: BLOCKED — ${blockReason(check)}`);
    } catch (draftError) {
      console.log(`FAILED: ${aiErrorMessage(draftError)}`);
    }
  }
}

await main();
process.exit(0);
