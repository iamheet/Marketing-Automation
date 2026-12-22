// Runs drizzle/seed.sql. Every insert in that file uses ON CONFLICT DO NOTHING, so running this
// again (e.g. after a fresh migrate) never duplicates rows or errors on data that is already there.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const seedFile = join(root, "drizzle", "seed.sql");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.");
  process.exit(1);
}

const sql = postgres(databaseUrl, { max: 1 });

try {
  await sql.unsafe(readFileSync(seedFile, "utf8"));
  const [{ topics }] = await sql`select count(*)::int as topics from public.topics`;
  const [{ pillars }] = await sql`select count(*)::int as pillars from public.pillars`;
  const [{ products }] = await sql`select count(*)::int as products from public.products`;
  console.log(
    `Seeded. Row counts — topics: ${topics}, pillars: ${pillars}, products: ${products}.`,
  );
} finally {
  await sql.end();
}
