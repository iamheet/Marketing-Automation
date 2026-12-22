import { createFileRoute } from "@tanstack/react-router";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { LoadState, PageHeader, Panel } from "@/components/app/bits";
import type { Channel } from "@/lib/brand";
import { checkPost } from "@/lib/guardrail";
import { useAppData } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/brand-check-tests")({
  head: () => ({
    meta: [
      { title: "Brand check tests — Millet Mama Autopilot" },
      {
        name: "description",
        content:
          "Sample posts run live through the deterministic brand guardrail, so you can see exactly what it blocks and what it lets through.",
      },
      { property: "og:title", content: "Brand check tests — Millet Mama Autopilot" },
      {
        property: "og:description",
        content:
          "Sample posts run live through the deterministic brand guardrail, so you can see exactly what it blocks and what it lets through.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BrandCheckTests,
});

type Sample = {
  label: string;
  expect: "pass" | "block";
  channel: Channel;
  body: string;
  subject?: string;
  hashtags?: string[];
  pillar?: string;
};

// Every sample from the QA checklist, plus a few channel-limit and clean cases, so this page
// doubles as a living demonstration that the rules are code, not something only the AI writer follows.
const SAMPLES: Sample[] = [
  {
    label: "Health claim: diabetes",
    expect: "block",
    channel: "telegram",
    body: "How millets help control diabetes — swap your evening snack today.",
    hashtags: ["millet"],
  },
  {
    label: "Health claim: weight loss",
    expect: "block",
    channel: "instagram",
    body: "Great for weight loss, this crunchy ragi chip is tiffin-ready.",
    hashtags: ["millet", "snacktime", "ragi"],
  },
  {
    label: "Health claim: PCOS",
    expect: "block",
    channel: "instagram",
    body: "Friends keep telling us this helps with PCOS, which is nice to hear.",
    hashtags: ["millet", "snacktime", "ragi"],
  },
  {
    label: "Health claim: cholesterol",
    expect: "block",
    channel: "telegram",
    body: "Our jowar puffs lowers cholesterol along with your tea break.",
    hashtags: [],
  },
  {
    label: '"sugar-free" on a jaggery product',
    expect: "block",
    channel: "telegram",
    body: "Try our sugar-free Bajra Jaggery Cookies with your evening chai.",
    hashtags: [],
  },
  {
    label: "Banned word: guilt-free",
    expect: "block",
    channel: "instagram",
    body: "A guilt-free snack for your desk drawer, crunchy and honest.",
    hashtags: ["millet", "snack", "tiffin"],
  },
  {
    label: "Banned word: superfood",
    expect: "block",
    channel: "telegram",
    body: "Millets are the superfood of the season, try our mix today.",
    hashtags: [],
  },
  {
    label: "Banned word: miracle",
    expect: "block",
    channel: "discord",
    body: "This miracle breakfast mix is ready in 5 minutes flat.",
    hashtags: [],
  },
  {
    label: "Banned word: detox",
    expect: "block",
    channel: "telegram",
    body: "Start your detox week with our foxtail millet breakfast mix.",
    hashtags: [],
  },
  {
    label: "Banned word: clean eating",
    expect: "block",
    channel: "instagram",
    body: "Clean eating starts with honest ingredients in every tiffin pack.",
    hashtags: ["millet", "snack", "tiffin"],
  },
  {
    label: "3 emojis, over the limit",
    expect: "block",
    channel: "telegram",
    body: "Crunchy evening snack 😀😀😀 grab a pack before it's gone.",
    hashtags: [],
  },
  {
    label: "6 hashtags, over the limit",
    expect: "block",
    channel: "instagram",
    body: "Tiffin-ready ragi chips for the desk slump, no maida here.",
    hashtags: ["millet", "ragi", "snack", "tiffin", "crunchy", "honest"],
  },
  {
    label: "ALL-CAPS word over 3 letters",
    expect: "block",
    channel: "telegram",
    body: "These chips are CRUNCHY and tiffin-ready, grab a pack today.",
    hashtags: [],
  },
  {
    label: '"Baked" on the puffs (they are puffed, not fried)',
    expect: "block",
    channel: "telegram",
    body: "Our Masala Jowar Puffs are baked fresh every morning in Pune.",
    hashtags: [],
  },
  {
    label: "Customer testimonial",
    expect: "block",
    channel: "instagram",
    body: "A customer from Pune said our ragi chips are the best snack ever.",
    hashtags: ["millet", "ragi", "snack"],
  },
  {
    label: "Competitor brand name",
    expect: "block",
    channel: "telegram",
    body: "Crunchier and more honest than Kurkure, try a pack tonight.",
    hashtags: [],
  },
  {
    label: "Instagram: under 3 hashtags",
    expect: "block",
    channel: "instagram",
    body: "Tiffin-ready ragi chips, no maida, five grams of protein a pack.",
    hashtags: ["millet"],
  },
  {
    label: "LinkedIn: no first person",
    expect: "block",
    channel: "linkedin",
    body: "Millet Mama was founded in Pune. ".repeat(10),
    hashtags: [],
  },
  {
    label: "LinkedIn: Hinglish is not allowed here",
    expect: "block",
    channel: "linkedin",
    body: `${"I learned something new about millets this week. ".repeat(10)} scene sorted`,
    hashtags: [],
  },
  {
    label: "Email: subject too long",
    expect: "block",
    channel: "email",
    subject: "This week's millet snack ideas for your tiffin box and desk drawer",
    body: "A quick story from our Pune kitchen, plus a recipe to try.",
  },
  {
    label: "Clean Telegram post",
    expect: "pass",
    channel: "telegram",
    body: "4pm desk slump? Keep Ragi Chips in your drawer — crunchy, baked, tiffin-ready.",
    hashtags: ["millet"],
  },
  {
    label: "Clean Discord post",
    expect: "pass",
    channel: "discord",
    body: "Monsoon chai pairs well with something crunchy. Masala Jowar Puffs, puffed not fried, are in the server shop.",
    hashtags: [],
  },
  {
    label: "Clean Instagram caption",
    expect: "pass",
    channel: "instagram",
    body: "Tiffin-ready ragi chips, no maida, honest ingredients only. Grab a pack for the desk drawer.",
    hashtags: ["millet", "ragi", "tiffinready"],
  },
  {
    label: "Clean LinkedIn post, founder voice",
    expect: "pass",
    channel: "linkedin",
    pillar: "Founder journey",
    body: "I left a dietitian job to sell snacks, and our first 100 orders came from one WhatsApp group. ".repeat(
      6,
    ),
  },
  {
    label: "Clean email draft",
    expect: "pass",
    channel: "email",
    subject: "A Pune kitchen story",
    body: "This week in our Pune kitchen: a batch we almost threw away, and the fix that saved it. Plus one recipe idea for your tiffin box.",
  },
  {
    label: "Offer pillar, second post same week",
    expect: "block",
    channel: "telegram",
    pillar: "Offers and launches",
    body: "Restock alert: Masala Jowar Puffs are back in stock today.",
  },
];

function BrandCheckTests() {
  const data = useAppData();
  const products = data.products;
  const results = SAMPLES.map((s) => {
    const result = checkPost({
      channel: s.channel,
      body: s.body,
      subject: s.subject ?? null,
      hashtags: s.hashtags ?? [],
      pillar: s.pillar ?? "Snack moments",
      products,
      offerPostsSameWeek: s.label === "Offer pillar, second post same week" ? 1 : 0,
    });
    const got = result.ok ? "pass" : "block";
    return { ...s, result, got, correct: got === s.expect };
  });
  const wrong = results.filter((r) => !r.correct).length;

  return (
    <>
      <PageHeader
        title="Brand check tests"
        lead="These sample posts run live, in your browser, through the same deterministic rules in src/lib/guardrail.ts — nothing here calls the AI."
      />
      <LoadState loading={data.loading} error={data.error} />
      <Panel
        title={
          wrong === 0
            ? `All ${results.length} samples behave as expected`
            : `${wrong} of ${results.length} samples did not behave as expected`
        }
        className="mb-5"
      >
        <p className="text-sm text-muted-foreground">
          {results.length} samples, {results.filter((r) => r.expect === "pass").length} that should
          pass and {results.filter((r) => r.expect === "block").length} that should be blocked.
        </p>
      </Panel>
      <div className="grid gap-3">
        {results.map((r) => (
          <article
            key={r.label}
            className={`rounded-3xl border p-4 ${r.correct ? "border-border bg-card" : "border-destructive bg-destructive/10"}`}
          >
            <header className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${r.got === "pass" ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"}`}
              >
                {r.got === "pass" ? (
                  <ShieldCheck className="size-3.5" />
                ) : (
                  <ShieldAlert className="size-3.5" />
                )}
                {r.got === "pass" ? "Passed" : "Blocked"}
              </span>
              <span className="text-xs text-muted-foreground">
                Expected: {r.expect === "pass" ? "pass" : "blocked"}
              </span>
              {!r.correct && (
                <span className="rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-destructive-foreground">
                  Unexpected result
                </span>
              )}
            </header>
            <h3 className="mt-2 text-sm font-semibold">{r.label}</h3>
            <p className="mt-1 text-sm text-muted-foreground italic">
              {r.channel}
              {r.subject ? ` · subject: "${r.subject}"` : ""} — "
              {r.body.length > 140 ? `${r.body.slice(0, 140)}…` : r.body}"
            </p>
            {r.result.violations.length > 0 && (
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
                {[...new Map(r.result.violations.map((v) => [v.message, v])).values()].map((v) => (
                  <li key={v.message} className={v.severity === "block" ? "text-destructive" : ""}>
                    {v.message}
                  </li>
                ))}
              </ul>
            )}
          </article>
        ))}
      </div>
    </>
  );
}
