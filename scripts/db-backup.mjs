// Dumps the db container's database with pg_dump, run inside the container (no local pg_dump
// install needed), to backups/<timestamp>.sql. Restore with:
//   docker compose --env-file .env.local exec -T db psql -U <POSTGRES_USER> -d <POSTGRES_DB> < backups/<file>.sql
// Into a *different*, already-created empty database, or after dropping and recreating the
// current one — this is a plain-SQL dump, so it re-creates tables that already exist otherwise.
import { mkdirSync, createWriteStream } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const backupsDir = join(root, "backups");
mkdirSync(backupsDir, { recursive: true });

const user = process.env.POSTGRES_USER;
const db = process.env.POSTGRES_DB;
if (!user || !db) {
  console.error(
    "POSTGRES_USER and POSTGRES_DB must be set. Copy .env.example to .env.local and fill it in.",
  );
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outFile = join(backupsDir, `${stamp}.sql`);

const child = spawn(
  "docker",
  [
    "compose",
    "--env-file",
    ".env.local",
    "exec",
    "-T",
    "db",
    "pg_dump",
    "-U",
    user,
    "-d",
    db,
    "--no-owner",
    "--no-privileges",
  ],
  {
    cwd: root,
    stdio: ["ignore", "pipe", "inherit"],
  },
);
child.stdout.pipe(createWriteStream(outFile));
child.on("exit", (code) => {
  if (code === 0) console.log(`Backup written to ${outFile}`);
  else {
    console.error(`pg_dump exited with code ${code}`);
    process.exit(code ?? 1);
  }
});
