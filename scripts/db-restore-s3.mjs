// Restores one dump from S3 into a *fresh, empty* database — never into the live one directly
// (this is a plain-SQL dump: replaying it over an existing schema re-creates tables that are
// already there and fails). Usage:
//   node scripts/db-restore-s3.mjs <object-key> <target-db-name>
// Then point DATABASE_URL at <target-db-name>, confirm the data looks right, and only then
// swap it in for real — see the runbook's "tested restore" section for the full drill.
import { mkdirSync, rmSync, createReadStream } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { once } from "node:events";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const [, , key, targetDb] = process.argv;
const user = process.env.POSTGRES_USER;
const bucket = process.env.BACKUP_S3_BUCKET;
if (!key || !targetDb || !user || !bucket) {
  console.error(
    "Usage: BACKUP_S3_BUCKET=... POSTGRES_USER=... node scripts/db-restore-s3.mjs <object-key> <target-db-name>",
  );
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

const tmpDir = join(root, "backups", "restore-tmp");
mkdirSync(tmpDir, { recursive: true });
const localFile = join(tmpDir, "restore.sql");

await run("aws", ["s3", "cp", `s3://${bucket}/${key}`, localFile]);
console.log(`Downloaded s3://${bucket}/${key}`);

await run("docker", [
  "compose",
  "exec",
  "-T",
  "db",
  "psql",
  "-U",
  user,
  "-c",
  `drop database if exists ${targetDb};`,
]);
await run("docker", [
  "compose",
  "exec",
  "-T",
  "db",
  "psql",
  "-U",
  user,
  "-c",
  `create database ${targetDb};`,
]);

const restore = spawn(
  "docker",
  ["compose", "exec", "-T", "db", "psql", "-U", user, "-d", targetDb],
  {
    cwd: root,
    stdio: ["pipe", "inherit", "inherit"],
  },
);
createReadStream(localFile).pipe(restore.stdin);
const [code] = await once(restore, "exit");
if (code !== 0) throw new Error(`psql restore exited ${code}`);
console.log(
  `Restored into database "${targetDb}". Point a test DATABASE_URL at it and check the data before using it for real.`,
);

rmSync(tmpDir, { recursive: true, force: true });
