// Deterministic brand check. Runs in the editor for live highlighting and on the server
// on every generate, every edit and again right before publishing.
import { CHANNEL_META, COMPETITORS, OFFER_PILLAR, type Channel } from "./brand";

export type Violation = {
  rule: string;
  severity: "block" | "warn";
  message: string;
  field: "body" | "subject" | "hashtags";
  start?: number;
  end?: number;
};
export type GuardProduct = { name: string; key_facts: string; sweetened_with: string; price_inr: number };
export type GuardInput = {
  channel: Channel;
  body: string;
  subject?: string | null;
  hashtags: string[];
  pillar?: string | null;
  products: GuardProduct[];
  /** Other offer posts already approved for the same channel in the same week. */
  offerPostsSameWeek?: number;
};
export type GuardResult = { ok: boolean; violations: Violation[] };

const HEALTH_CLAIMS =
  /\b(cur(?:e|es|ed|ing)|treat(?:s|ed|ing|ment|ments)?|prevent(?:s|ed|ing|ion)?|diabet(?:es|ic|ics)|weight[\s-]?loss|los(?:e|es|ing) weight|fat[\s-]?loss|burns? fat|slimming|pcos|pcod|cholesterol|thyroid|immunity[\s-]?boost(?:er|ers|ing)?|boosts? (?:your )?immunity|helps? with|good for (?:your|the) (?:heart|gut|liver|kidneys?|skin|bones)|heart[\s-]?healthy|blood[\s-]?sugar|blood[\s-]?pressure|controls? (?:your )?sugar|anti[\s-]?inflammatory|cancer|medicinal|doctor[\s-]?recommended|clinically|heal(?:s|ed|ing)?|remedy|remedies|disease|obesity)\b/gi;
const SUGAR_FREE = /\b(sugar[\s-]?free|zero[\s-]sugar)\b/gi;
const BANNED = /\b(guilt[\s-]?free|superfoods?|miracles?|detox(?:es|ing)?|clean[\s-]eating)\b/gi;
const ALL_CAPS = /\b[A-Z]{4,}\b/g;
const EMOJI = /\p{Extended_Pictographic}/gu;
const HASHTAG = /#[\p{L}\p{N}_]+/gu;
const BAKE = /\bbak(?:e|ed|es|ing)\b/gi;
const HINGLISH =
  /\b(ka|ki|ke|hai|hain|nahi|nahin|kya|yaar|chalo|accha|achha|wala|wali|mast|ekdum|bhai|arre|toh|aur|kuch|jaldi|apna|apni|khao|scene sorted)\b/gi;
const TESTIMONIALS = [
  /\b(reviews?|testimonials?|rated us|[45][\s-]?stars?|five[\s-]stars?)\b/gi,
  /\bcustomers? (?:said|says|say|wrote|writes|told us)\b/gi,
  /["“][^"”]{8,}["”]\s*[-–—]\s*[A-Z][a-z]+/g,
  /\b(?:Mr|Mrs|Ms|Dr)\.? [A-Z][a-z]+/g,
  /\b[A-Z][a-z]+ (?:from|in) (?:Pune|Mumbai|Delhi|Bengaluru|Bangalore|Hyderabad|Chennai|Kolkata) (?:said|says|wrote|ordered|loves|loved)\b/g,
];
const PRICE = /(?:₹|Rs\.?|INR)\s?(\d[\d,]*)/gi;
const PRODUCT_NOUNS = ["breakfast mix", "tiffin pack", "gift box", "chips", "puffs", "cookies", "namkeen"];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const COMPETITOR_RE = new RegExp(`\\b(${COMPETITORS.map(esc).join("|")})(?![\\p{L}])`, "giu");

export const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

export function allHashtags(body: string, hashtags: string[]): string[] {
  const set = new Set<string>();
  for (const h of hashtags) {
    const clean = h.replace(/^#+/, "").trim().toLowerCase();
    if (clean) set.add(clean);
  }
  for (const m of body.matchAll(HASHTAG)) set.add(m[0].slice(1).toLowerCase());
  return [...set];
}

function nounsOf(name: string): string[] {
  const lower = name.toLowerCase();
  return PRODUCT_NOUNS.filter((n) => lower.includes(n));
}
const nounRe = (noun: string) => new RegExp(`\\b${esc(noun).replace(/s$/, "s?")}\\b`, "gi");

export function checkPost(input: GuardInput): GuardResult {
  const v: Violation[] = [];
  const body = input.body ?? "";
  const subject = input.subject ?? "";
  const label = CHANNEL_META[input.channel].label;
  const fields: { field: Violation["field"]; text: string }[] = [
    { field: "body", text: body },
    { field: "subject", text: subject },
    { field: "hashtags", text: input.hashtags.join(" ") },
  ];

  const scan = (re: RegExp, rule: string, message: (m: string) => string) => {
    for (const f of fields) {
      for (const m of f.text.matchAll(re)) {
        const start = m.index ?? 0;
        v.push({ rule, severity: "block", message: message(m[0]), field: f.field, start, end: start + m[0].length });
      }
    }
  };

  scan(HEALTH_CLAIMS, "health_claim", (m) => `"${m}" reads as a health or medical claim.`);
  scan(SUGAR_FREE, "sugar_free", (m) => `"${m}" is never allowed; our sweet products use jaggery or cane sugar.`);
  scan(BANNED, "banned_word", (m) => `"${m}" is on the banned words list.`);
  scan(ALL_CAPS, "all_caps", (m) => `"${m}" is in all caps.`);
  scan(COMPETITOR_RE, "competitor", (m) => `"${m}" names another brand.`);
  for (const re of TESTIMONIALS) {
    scan(re, "testimonial", (m) => `"${m}" looks like a customer name, review or testimonial.`);
  }

  // Prices must come from the products list.
  const prices = new Set(input.products.map((p) => p.price_inr));
  scan(PRICE, "price", (m) => `${m} is not a price in the products list.`);
  for (let i = v.length - 1; i >= 0; i--) {
    const item = v[i];
    if (item?.rule !== "price") continue;
    const source = item.field === "body" ? body : item.field === "subject" ? subject : "";
    const amount = Number(source.slice(item.start ?? 0, item.end ?? 0).replace(/[^\d]/g, ""));
    if (prices.has(amount)) v.splice(i, 1);
  }

  // Emojis: more than 2 across the post.
  const emojis = [...body.matchAll(EMOJI)];
  const subjectEmojis = [...subject.matchAll(EMOJI)].length;
  if (emojis.length + subjectEmojis > 2) {
    const extra = emojis.slice(Math.max(0, 2 - subjectEmojis));
    if (extra.length === 0) {
      v.push({ rule: "emoji", severity: "block", message: "More than 2 emojis.", field: "subject" });
    }
    for (const m of extra) {
      const start = m.index ?? 0;
      v.push({ rule: "emoji", severity: "block", message: `More than 2 emojis (${emojis.length + subjectEmojis} used).`, field: "body", start, end: start + m[0].length });
    }
  }

  // Hashtags: more than 5 anywhere.
  const tags = allHashtags(body, input.hashtags);
  if (tags.length > 5) {
    v.push({ rule: "hashtags", severity: "block", message: `${tags.length} hashtags; the limit is 5.`, field: "hashtags" });
  }

  // "Baked" only next to a baked product.
  const baked = input.products.filter((p) => /\bbaked\b/i.test(p.key_facts));
  const bakedNouns = new Set(baked.flatMap((p) => nounsOf(p.name)));
  const otherNouns = [
    ...new Set(input.products.filter((p) => !baked.includes(p)).flatMap((p) => nounsOf(p.name))),
  ].filter((n) => !bakedNouns.has(n));
  const mentions = (text: string, nouns: Iterable<string>) => {
    const found: { index: number; noun: string }[] = [];
    for (const n of nouns) for (const m of text.matchAll(nounRe(n))) found.push({ index: m.index ?? 0, noun: n });
    return found;
  };
  const anyBaked = mentions(body, bakedNouns).length > 0;
  const anyOther = mentions(body, otherNouns);
  for (const m of body.matchAll(BAKE)) {
    const at = m.index ?? 0;
    let s = at;
    while (s > 0 && !/[.!?\n]/.test(body[s - 1] ?? "")) s--;
    let e = at;
    while (e < body.length && !/[.!?\n]/.test(body[e] ?? "")) e++;
    const sentence = body.slice(s, e);
    const near = [
      ...mentions(sentence, bakedNouns).map((x) => ({ ...x, baked: true })),
      ...mentions(sentence, otherNouns).map((x) => ({ ...x, baked: false })),
    ].sort((a, b) => Math.abs(a.index + s - at) - Math.abs(b.index + s - at))[0];
    const wrong = near ? !near.baked : !anyBaked && anyOther.length > 0;
    if (wrong) {
      const what = near?.noun ?? anyOther[0]?.noun ?? "this product";
      v.push({
        rule: "baked",
        severity: "block",
        message: `"${m[0]}" is used for ${what}, which is not a baked product. Only the Ragi Chips are baked.`,
        field: "body",
        start: at,
        end: at + m[0].length,
      });
    }
  }

  // Channel limits.
  const words = wordCount(body);
  const block = (rule: string, message: string, field: Violation["field"] = "body") =>
    v.push({ rule, severity: "block", message, field });
  if (body.trim().length === 0) block("empty", "The post has no text.");
  if (input.channel === "instagram") {
    if (words >= 150) block("length", `Instagram captions stay under 150 words (now ${words}).`);
    if (tags.length < 3) block("hashtags", `Instagram needs 3-5 hashtags (now ${tags.length}).`, "hashtags");
  }
  if (input.channel === "linkedin") {
    if (words < 120 || words > 250) block("length", `LinkedIn posts are 120-250 words (now ${words}).`);
    if (!/\b(I|I'm|I've|my|me|we|our|us)\b/.test(body)) {
      block("first_person", "LinkedIn posts are written in the founder's first person.");
    }
  }
  if (input.channel === "email") {
    if (subject.trim().length === 0) block("subject", "The email needs a subject.", "subject");
    if (subject.length >= 50) block("subject", `Email subjects stay under 50 characters (now ${subject.length}).`, "subject");
  }
  if (input.channel === "linkedin" || input.channel === "email") {
    scan(HINGLISH, "hinglish", (m) => `"${m}" is Hinglish, which is not used on ${label}.`);
  }
  if (input.channel === "telegram" && body.length > 4096) {
    block("length", `Telegram messages can be 4096 characters at most (now ${body.length}).`);
  }
  if (input.channel === "discord" && body.length > 2000) {
    block("length", `Discord messages can be 2000 characters at most (now ${body.length}).`);
  }
  if ((input.channel === "telegram" || input.channel === "discord") && words > 90) {
    v.push({ rule: "length", severity: "warn", message: `${label} posts work best short (now ${words} words).`, field: "body" });
  }
  if (input.pillar === OFFER_PILLAR && (input.offerPostsSameWeek ?? 0) >= 1) {
    block("offer_limit", `${label} already has an offer post that week. The limit is 1 offer post per week per channel.`);
  }

  return { ok: !v.some((x) => x.severity === "block"), violations: v };
}

export function riskLevel(pillar: string, result: GuardResult): "low" | "medium" | "high" {
  if (!result.ok || pillar === "Offers and launches" || pillar === "Founder journey") return "high";
  if ((pillar === "Millet 101" || pillar === "Snack moments") && result.violations.length === 0) return "low";
  return "medium";
}
