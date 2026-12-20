// Brand rules and channel facts shared by the browser and the server.
export const BRAND_VOICE = `Warm, a little cheeky, like a friend who knows a lot about food but never lectures. Simple English. Hinglish allowed on Instagram and WhatsApp/Telegram ("snack-time ka scene sorted") but not on LinkedIn or email. Short sentences, one idea per post. Proud of Indian grains without being preachy. Words we like: millet, crunchy, honest ingredients, tiffin-ready, desk snack, no maida, baked not fried (only for baked products), grandma-approved. Avoid: guilt-free, superfood, miracle, detox, clean eating; all caps; more than 2 emojis or 5 hashtags; naming other brands. Never: health or medical claims, weight-loss promises, "sugar-free" for products with jaggery or any sweetener, customer names/photos/reviews without permission, posts about competitors.
Channel notes: Instagram visual-first, caption under 150 words, 3-5 hashtags, soft call to action. LinkedIn: founder's voice, first person, a lesson or story, no hard selling, 120-250 words. Email: one main story, one product highlight, one recipe or tip; subject under 50 characters. WhatsApp/Telegram: short, friendly, offer-led, at most once a week.`;

export const CHANNELS = ["telegram", "discord", "instagram", "linkedin", "email"] as const;
export type Channel = (typeof CHANNELS)[number];
export const isChannel = (v: string): v is Channel => (CHANNELS as readonly string[]).includes(v);

export const CHANNEL_META: Record<
  Channel,
  { label: string; publishable: boolean; format: string; needs: string }
> = {
  telegram: {
    label: "Telegram",
    publishable: true,
    format:
      "Short and friendly, 30-70 words. Hinglish is welcome. Plain text only, no markdown. 0-2 hashtags.",
    needs: "A bot from @BotFather added as admin to your channel.",
  },
  discord: {
    label: "Discord",
    publishable: true,
    format:
      "Short and friendly, 30-70 words, written for a community server. Plain text only. 0-2 hashtags.",
    needs: "A webhook created in the server channel's Integrations settings.",
  },
  instagram: {
    label: "Instagram",
    publishable: false,
    format:
      "Visual-first caption under 150 words with a soft call to action. Hinglish is welcome. Exactly 3-5 hashtags.",
    needs:
      "An Instagram Business account linked to a Facebook Page, plus a Meta app approved for instagram_content_publish. Every post also needs an image.",
  },
  linkedin: {
    label: "LinkedIn",
    publishable: false,
    format:
      "Founder's voice in first person (I / we). A lesson or story, no hard selling. 120-250 words. Plain English only, no Hinglish. 0-3 hashtags.",
    needs:
      "A LinkedIn developer app with the w_member_social permission (and Community Management API approval for company pages).",
  },
  email: {
    label: "Email",
    publishable: false,
    format:
      "One main story, one product highlight, one recipe or tip. Subject under 50 characters. Plain English only, no Hinglish. No hashtags.",
    needs: "A sending domain verified with an email provider such as Resend, and a subscriber list.",
  },
};

export const OFFER_PILLAR = "Offers and launches";
export const LOW_RISK_PILLARS = ["Millet 101", "Snack moments"];
export const ALWAYS_HUMAN_PILLARS = ["Offers and launches", "Founder journey"];

export const COMPETITORS = [
  "Slurrp Farm", "Soulfull", "Too Yumm", "Lay's", "Lays", "Kurkure", "Haldiram's", "Haldiram",
  "Bingo", "Yoga Bar", "Yogabar", "The Whole Truth", "Whole Truth", "Open Secret", "Britannia",
  "Parle", "Sunfeast", "Epigamia", "Wingreens", "Farmley", "Snackible", "Sweet Karam Coffee",
  "Millet Amma", "Troo Good", "Balaji", "Pringles", "Doritos", "Cornitos", "Nestle", "Kellogg's",
  "Kelloggs", "Bagrry's", "24 Mantra", "Eat Better", "Tata Sampann", "Paper Boat", "Bikaji",
  "Cadbury", "Oreo", "Maggi", "Uncle Chipps",
];

// Dates shown as calendar markers (month is 1-12).
export const KEY_DATES = [
  { month: 1, day: 14, label: "Makar Sankranti" },
  { month: 1, day: 15, label: "Ragi Choco Cookies launch" },
];
export const LAUNCH = { month: 1, day: 15 };

// Posts per week the team aims for; email is one newsletter every two weeks.
export const WEEKLY_TARGETS: Partial<Record<Channel, number>> = { instagram: 4, linkedin: 3, email: 0.5 };

export const BACKOFF_MINUTES = [1, 5, 15];
export const MAX_ATTEMPTS = 4;

export function composeText(body: string, hashtags: string[]): string {
  const tags = hashtags
    .map((h) => h.replace(/^#+/, "").trim())
    .filter((h) => h.length > 0 && !new RegExp(`#${h}\\b`, "i").test(body))
    .map((h) => `#${h}`);
  return tags.length > 0 ? `${body.trim()}\n\n${tags.join(" ")}` : body.trim();
}
