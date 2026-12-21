import { z } from "zod";
import { AIProviderError, callAIProvider, getAIConfig } from "@/lib/ai-providers.server";
import { BRAND_VOICE, CHANNEL_META, type Channel } from "@/lib/brand";

export type Draft = { subject: string; body: string; hashtags: string[] };
type ProductFact = {
  sku: string;
  name: string;
  price_inr: number;
  pack_size: string;
  key_facts: string;
  sweetened_with: string;
};

// One schema, two shapes: SCHEMA is the JSON-schema form every provider's API is given (and that
// goes into the prompt text itself, since not every "openai-compatible" backend actually enforces
// it — see ai-providers.server.ts). DraftShape is the same thing as a zod validator, which is
// what actually decides whether a response counts as valid, regardless of what the provider's API
// claims to guarantee.
const SCHEMA = {
  type: "object",
  properties: {
    subject: { type: "string" },
    body: { type: "string" },
    hashtags: { type: "array", items: { type: "string" } },
  },
  required: ["subject", "body", "hashtags"],
  additionalProperties: false,
};
const DraftShape = z
  .object({
    subject: z.string(),
    body: z.string(),
    hashtags: z.array(z.string()),
  })
  .strict();

export function aiErrorMessage(error: unknown): string {
  if (error instanceof AIProviderError) {
    // status and a short message only — never the prompt or the key, which this error never carries.
    console.error("AI draft failed", { status: error.status ?? null, message: error.message });
    if (error.status === 429) return "The AI writer is busy. Try again in a minute.";
    return "The AI writer could not produce a draft. Try again.";
  }
  console.error("AI draft failed", error instanceof Error ? error.message : "unknown error");
  return "The AI writer could not produce a draft. Try again.";
}

function parseAndValidate(
  raw: string,
): { ok: true; data: z.infer<typeof DraftShape> } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: "the response was not valid JSON" };
  }
  const result = DraftShape.safeParse(json);
  if (!result.success) {
    const detail = result.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    return { ok: false, error: detail };
  }
  return { ok: true, data: result.data };
}

function normalize(data: z.infer<typeof DraftShape>, channel: Channel): Draft {
  const hashtags = data.hashtags
    .map((h) => h.replace(/^#+/, "").replace(/\s+/g, ""))
    .filter(Boolean)
    .slice(0, 5);
  return {
    subject: channel === "email" ? data.subject.trim() : "",
    body: data.body.trim(),
    hashtags: channel === "email" ? [] : hashtags,
  };
}

export async function draftWithAI(input: {
  channel: Channel;
  topic: string;
  pillar: string;
  pillarDescription: string;
  products: ProductFact[];
  feedback?: string | undefined;
}): Promise<Draft> {
  const config = getAIConfig();
  const meta = CHANNEL_META[input.channel];
  const system = `You write marketing posts for Millet Mama, a 6-person millet-snack startup in Pune, India.

BRAND VOICE
${BRAND_VOICE}

HARD RULES (a post that breaks any of these is thrown away)
- Use only the product facts and prices listed by the user. Never invent facts, numbers, ingredients, offers, discounts or prices. If no product fits, write about the topic without naming one.
- No health or medical claims of any kind. Never use: cure, treat, prevent, diabetes, weight loss, PCOS, cholesterol, thyroid, immunity, "helps with", "good for your heart", heal, disease.
- Never say "sugar-free". Never say guilt-free, superfood, miracle, detox, clean eating.
- "Baked" only for the Ragi Chips. The Masala Jowar Puffs are "puffed not fried". Do not call any other product baked.
- At most 2 emojis, at most 5 hashtags, no words in all caps.
- No customer names, reviews or testimonials. No other brand names.
- Prices are written as ₹ followed by the number from the list.

FORMAT FOR ${meta.label.toUpperCase()}
${meta.format}

Return ONLY a JSON object matching this schema, with no other text before or after it:
${JSON.stringify(SCHEMA)}
subject: ${input.channel === "email" ? "under 50 characters" : "an empty string"}. body: the post text, without the hashtags. hashtags: words without the # sign.`;

  const user = `Pillar: ${input.pillar} — ${input.pillarDescription}
Topic: ${input.topic}

Products (the only facts and prices you may use):
${input.products.map((p) => `- ${p.name} (${p.sku}): ₹${p.price_inr}, ${p.pack_size}. ${p.key_facts}. Sweetened with: ${p.sweetened_with}.`).join("\n")}
${input.feedback ? `\nYour last draft was rejected by the brand check. Fix these problems:\n${input.feedback}` : ""}`;

  const firstRaw = await callAIProvider(config, system, user, SCHEMA);
  let result = parseAndValidate(firstRaw);
  if (!result.ok) {
    const retryUser = `${user}

Your previous response did not match the required JSON schema (${result.error}). Return ONLY the corrected JSON object matching the schema exactly, with no other text.`;
    const secondRaw = await callAIProvider(config, system, retryUser, SCHEMA);
    result = parseAndValidate(secondRaw);
    if (!result.ok) {
      throw new AIProviderError(
        `AI output did not match the schema after a retry (${result.error}).`,
      );
    }
  }
  return normalize(result.data, input.channel);
}
