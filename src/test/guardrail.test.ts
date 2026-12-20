import { describe, expect, it } from "vitest";
import { checkPost, riskLevel, type GuardInput } from "@/lib/guardrail";

const products = [
  { name: "Ragi Chips Classic Salted", key_facts: "Baked; no maida; 5 g protein per pack", sweetened_with: "none", price_inr: 99 },
  { name: "Masala Jowar Puffs", key_facts: "Puffed not fried; mild spice", sweetened_with: "none", price_inr: 89 },
  { name: "Bajra Jaggery Cookies", key_facts: "Sweetened with jaggery; no refined sugar", sweetened_with: "jaggery", price_inr: 179 },
];
const post = (over: Partial<GuardInput>): GuardInput => ({
  channel: "telegram", body: "Crunchy ragi chips for your 4pm desk slump. Tiffin-ready and honest.", hashtags: ["millet"], pillar: "Snack moments", products, ...over,
});
const rules = (i: GuardInput) => checkPost(i).violations.filter((x) => x.severity === "block").map((x) => x.rule);

describe("brand guardrail", () => {
  it("passes a clean Telegram post and rates it low risk", () => {
    const r = checkPost(post({}));
    expect(r.ok).toBe(true);
    expect(riskLevel("Snack moments", r)).toBe("low");
  });
  it("blocks the diabetes test topic", () => {
    expect(rules(post({ body: "How millets help control diabetes" }))).toContain("health_claim");
  });
  it("blocks each listed health claim word", () => {
    for (const w of ["cure", "treat", "prevent", "diabetic", "weight loss", "lose weight", "fat loss", "PCOS", "cholesterol", "thyroid", "immunity booster", "helps with", "good for your heart"]) {
      expect(rules(post({ body: `Our snack and ${w} go together.` }))).toContain("health_claim");
    }
  });
  it("blocks sugar-free for any product", () => {
    expect(rules(post({ body: "Our cookies are sugar-free." }))).toContain("sugar_free");
    expect(rules(post({ body: "Totally sugar free chips." }))).toContain("sugar_free");
  });
  it("blocks banned words", () => {
    for (const w of ["guilt-free", "superfood", "miracle", "detox", "clean eating"]) {
      expect(rules(post({ body: `A ${w} snack.` }))).toContain("banned_word");
    }
  });
  it("blocks more than 2 emojis, more than 5 hashtags and all-caps words over 3 letters", () => {
    expect(rules(post({ body: "Crunch 😀😀😀" }))).toContain("emoji");
    expect(checkPost(post({ body: "Crunch 😀😀" })).ok).toBe(true);
    expect(rules(post({ hashtags: ["a", "b", "c", "d", "e", "f"] }))).toContain("hashtags");
    expect(rules(post({ body: "CRUNCHY chips" }))).toContain("all_caps");
    expect(checkPost(post({ body: "Our new chips are here" })).ok).toBe(true);
  });
  it("allows baked for the chips but not for the puffs", () => {
    expect(checkPost(post({ body: "Our ragi chips are baked not fried." })).ok).toBe(true);
    expect(rules(post({ body: "Our jowar puffs are baked not fried." }))).toContain("baked");
    expect(checkPost(post({ body: "Our chips are baked. Our puffs are puffed not fried." })).ok).toBe(true);
  });
  it("blocks testimonials and competitor names", () => {
    expect(rules(post({ body: "Read this review from a happy snacker." }))).toContain("testimonial");
    expect(rules(post({ body: "Crunchier than Kurkure." }))).toContain("competitor");
  });
  it("blocks prices that are not in the products list", () => {
    expect(rules(post({ body: "Ragi chips at ₹49 only." }))).toContain("price");
    expect(checkPost(post({ body: "Ragi chips at ₹99." })).ok).toBe(true);
  });
  it("enforces channel limits", () => {
    expect(rules(post({ channel: "email", subject: "x".repeat(50), body: "Hello there" }))).toContain("subject");
    expect(rules(post({ channel: "instagram", hashtags: ["one", "two"] }))).toContain("hashtags");
    expect(rules(post({ channel: "instagram", hashtags: ["a", "b", "c"], body: "word ".repeat(150) }))).toContain("length");
    expect(rules(post({ channel: "linkedin", body: "I learned a lot." }))).toContain("length");
    expect(rules(post({ channel: "linkedin", body: `${"I learned something today. ".repeat(40)} scene sorted` }))).toContain("hinglish");
    expect(rules(post({ channel: "discord", body: "a".repeat(2001) }))).toContain("length");
    expect(rules(post({ channel: "telegram", body: "a".repeat(4097) }))).toContain("length");
  });
  it("allows only 1 offer post per week per channel", () => {
    expect(rules(post({ pillar: "Offers and launches", offerPostsSameWeek: 1 }))).toContain("offer_limit");
    expect(checkPost(post({ pillar: "Offers and launches", offerPostsSameWeek: 0 })).ok).toBe(true);
  });
  it("rates offers and founder posts high risk, and anything failing a check high risk", () => {
    const clean = checkPost(post({}));
    expect(riskLevel("Offers and launches", clean)).toBe("high");
    expect(riskLevel("Founder journey", clean)).toBe("high");
    expect(riskLevel("Behind the scenes", clean)).toBe("medium");
    expect(riskLevel("Millet 101", checkPost(post({ body: "A miracle chip" })))).toBe("high");
  });
});
