// Production backup: pg_dump inside the db container (same as scripts/db-backup.mjs), then
// uploaded to S3 via the AWS CLI already on the box (the EC2 runbook installs it). Meant to run
// from a daily cron entry — see the runbook for the exact line. Bucket lifecycle rules handle
// retention; this script does not delete anything itself.
import { mkdirSync, createWriteStream, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const backupsDir = join(root, "backups");
mkdirSync(backupsDir, { recursive: true });

const user = process.env.POSTGRES_USER;
const db = process.env.POSTGRES_DB;
const bucket = process.env.BACKUP_S3_BUCKET;
if (!user || !db || !bucket) {
  console.error("POSTGRES_USER, POSTGRES_DB and BACKUP_S3_BUCKET must all be set.");
  process.exit(1);
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: "inherit", ...opts });
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`)),
    );
  });
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const fileName = `${stamp}.sql`;
const outFile = join(backupsDir, fileName);

const dump = spawn(
  "docker",
  ["compose", "exec", "-T", "db", "pg_dump", "-U", user, "-d", db, "--no-owner", "--no-privileges"],
  { cwd: root, stdio: ["ignore", "pipe", "inherit"] },
);
await new Promise((resolve, reject) => {
  dump.stdout.pipe(createWriteStream(outFile));
  dump.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`pg_dump exited ${code}`))));
});
console.log(`Dumped to ${outFile}`);

await run("aws", ["s3", "cp", outFile, `s3://${bucket}/${fileName}`]);
console.log(`Uploaded to s3://${bucket}/${fileName}`);

// S3 is the real retention store (with its own lifecycle rule); don't also accumulate dumps
// on the box's own disk.
rmSync(outFile);
