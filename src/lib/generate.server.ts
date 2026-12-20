import { GatewayError, streamResponse } from "@lovable.dev/ai-gateway";
import { BRAND_VOICE, CHANNEL_META, type Channel } from "@/lib/brand";

export type Draft = { subject: string; body: string; hashtags: string[] };
type ProductFact = { sku: string; name: string; price_inr: number; pack_size: string; key_facts: string; sweetened_with: string };

const SCHEMA = {
  type: "object",
  properties: {
    subject: { type: "string" },
    body: { type: "string" },
    hashtags: { type: "array", items: { type: "string" } },
  },
  required: ["subject", "body", "hashtags"],
  additionalProperties: false,
} as const;

export function aiErrorMessage(error: unknown): string {
  if (error instanceof GatewayError) {
    console.error("AI gateway error", error.code, error.httpStatus);
    if (error.httpStatus === 402) return "AI credits have run out. Top up to keep generating drafts.";
    if (error.httpStatus === 429) return "The AI writer is busy. Try again in a minute.";
  } else {
    console.error("AI draft failed", error);
  }
  return "The AI writer could not produce a draft. Try again.";
}

export async function draftWithAI(input: {
  channel: Channel;
  topic: string;
  pillar: string;
  pillarDescription: string;
  products: ProductFact[];
  feedback?: string | undefined;
}): Promise<Draft> {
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

Return JSON with: subject (${input.channel === "email" ? "under 50 characters" : "an empty string"}), body (the post text, without the hashtags), hashtags (words without the # sign).`;

  const user = `Pillar: ${input.pillar} — ${input.pillarDescription}
Topic: ${input.topic}

Products (the only facts and prices you may use):
${input.products.map((p) => `- ${p.name} (${p.sku}): ₹${p.price_inr}, ${p.pack_size}. ${p.key_facts}. Sweetened with: ${p.sweetened_with}.`).join("\n")}
${input.feedback ? `\nYour last draft was rejected by the brand check. Fix these problems:\n${input.feedback}` : ""}`;

  const stream = await streamResponse({
    model: "openai/gpt-6.1-sol",
    input: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    text: { format: { type: "json_schema", name: "post_draft", schema: SCHEMA, strict: true } },
  });
  let text = "";
  for await (const event of stream) {
    if (event.type === "response.output_text.delta") text += event.delta;
  }
  const parsed = JSON.parse(text) as Partial<Draft>;
  const hashtags = (Array.isArray(parsed.hashtags) ? parsed.hashtags : [])
    .map((h) => String(h).replace(/^#+/, "").replace(/\s+/g, ""))
    .filter(Boolean)
    .slice(0, 5);
  return {
    subject: input.channel === "email" ? String(parsed.subject ?? "").trim() : "",
    body: String(parsed.body ?? "").trim(),
    hashtags: input.channel === "email" ? [] : hashtags,
  };
}
