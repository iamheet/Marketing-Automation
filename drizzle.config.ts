// Used for drizzle-kit introspection/studio only — migrations themselves are hand-written SQL
// applied by scripts/db-migrate.mjs (see drizzle/migrations/), not drizzle-kit generate/migrate.
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./drizzle/schema.ts",
  out: "./drizzle/migrations",
  dbCredentials: {
    url: process.env["DATABASE_URL"] ?? "",
  },
});
