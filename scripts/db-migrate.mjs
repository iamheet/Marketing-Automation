// Applies every .sql file in drizzle/migrations, in filename order, inside its own transaction,
// and records it in _migrations so a re-run only applies what's new. No drizzle-kit migration
// runner: these files are hand-written SQL (not generated from a schema.ts), so a plain,
// auditable runner is a better fit than a tool built around drizzle-kit's own generated format.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const migrationsDir = join(root, "drizzle", "migrations");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.");
  process.exit(1);
}

const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });

async function main() {
  await sql`create table if not exists public._migrations (
    filename text primary key,
    applied_at timestamptz not null default now()
  )`;

  const applied = new Set(
    (await sql`select filename from public._migrations`).map((r) => r.filename),
  );
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  let ran = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const text = readFileSync(join(migrationsDir, file), "utf8");
    console.log(`Applying ${file}...`);
    await sql.begin(async (tx) => {
      await tx.unsafe(text);
      await tx`insert into public._migrations (filename) values (${file})`;
    });
    ran++;
  }

  console.log(
    ran === 0 ? "Nothing to migrate; database is up to date." : `Applied ${ran} migration(s).`,
  );
}

try {
  await main();
} finally {
  await sql.end();
}
