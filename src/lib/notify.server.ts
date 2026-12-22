// Batches "a draft finished generating" events into one email, sent once nothing else is still
// generating — so clicking Generate on 5 topics in a row produces one summary once all 5 land,
// not five separate emails. In-memory only, not a database-backed job queue: this one process is
// the only thing that ever calls generatePost, and a restart mid-batch just means whatever was
// still in flight gets its own (smaller) summary afterwards instead of joining the first one.
import { rawSql } from "@/integrations/postgres/client.server";

export type DraftOutcome = {
  topic: string;
  channel: string;
  status: "needs_review" | "scheduled" | "blocked" | "failed";
};

let pending = 0;
let batch: DraftOutcome[] = [];

/** Call before starting a real generation attempt — not for an early validation failure (unknown
 * topic, locked post) where nothing was actually attempted. */
export function beginGeneration(): void {
  pending++;
}

/** Call exactly once for every beginGeneration(), on every exit path (success, blocked, or a
 * caught AI failure) so the pending count always returns to zero and the batch email still goes
 * out even when part of the batch failed. */
export async function endGeneration(outcome: DraftOutcome): Promise<void> {
  batch.push(outcome);
  pending = Math.max(0, pending - 1);
  if (pending === 0) {
    const toSend = batch;
    batch = [];
    await sendDraftBatchEmail(toSend).catch((error) => {
      console.error(
        "Draft batch notification email failed",
        error instanceof Error ? error.message : "unknown error",
      );
    });
  }
}

async function founderEmail(): Promise<string | null> {
  const sql = rawSql();
  const [row] = await sql<{ email: string }[]>`
    select u.email from users u
    join user_roles ur on ur.user_id = u.id
    where ur.role = 'founder'
    limit 1
  `;
  return row?.email ?? null;
}

async function sendDraftBatchEmail(outcomes: DraftOutcome[]): Promise<void> {
  if (outcomes.length === 0) return;
  const apiKey = process.env["RESEND_API_KEY"];
  if (!apiKey) return; // Not configured — silently a no-op, same as an unconfigured channel.
  const to = await founderEmail();
  if (!to) return;

  const lines = outcomes.map((o) => `- ${o.topic} (${o.channel}): ${o.status}`);
  const subject =
    outcomes.length === 1 ? "1 draft generated" : `${outcomes.length} drafts generated`;
  const text = `Millet Mama Autopilot finished generating:\n\n${lines.join("\n")}\n\nOpen the Inbox to review: needs_review and blocked drafts are waiting for you; scheduled ones will go out on their own.`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      from: process.env["RESEND_FROM"] || "Millet Mama Autopilot <onboarding@resend.dev>",
      to,
      subject,
      text,
    }),
  });
  if (!res.ok) {
    // Status only, never the key or the recipient's full address.
    console.error("Resend API error", res.status);
  }
}
