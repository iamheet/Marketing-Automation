// Mirrors drizzle/migrations/*.sql exactly — this file documents/types the schema for drizzle-kit
// introspection and for new Phase 3+ code (auth, and anything else written against drizzle-orm
// directly). The existing business-logic files still go through the Supabase-compatible shim in
// src/integrations/postgres/client.server.ts, not through these table objects.
import { boolean, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const appRole = pgEnum("app_role", ["founder", "editor"]);
export const postStatus = pgEnum("post_status", [
  "draft",
  "needs_review",
  "approved",
  "scheduled",
  "publishing",
  "published",
  "failed",
  "blocked",
]);

export const userRoles = pgTable("user_roles", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull(),
  role: appRole("role").notNull(),
});

export const pillars = pgTable("pillars", {
  name: text("name").primaryKey(),
  description: text("description").notNull().default(""),
  targetSharePercent: integer("target_share_percent").notNull(),
  bestChannels: text("best_channels").array().notNull().default([]),
  autoApprove: boolean("auto_approve").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const products = pgTable("products", {
  sku: text("sku").primaryKey(),
  name: text("name").notNull(),
  priceInr: integer("price_inr").notNull(),
  packSize: text("pack_size").notNull(),
  keyFacts: text("key_facts").notNull().default(""),
  sweetenedWith: text("sweetened_with").notNull().default("none"),
});

export const topics = pgTable(
  "topics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    pillar: text("pillar")
      .notNull()
      .references(() => pillars.name, { onUpdate: "cascade" }),
    topic: text("topic").notNull(),
    status: text("status").notNull().default("new"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("topics_pillar_idx").on(t.pillar)],
);

export const posts = pgTable(
  "posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(),
    body: text("body").notNull().default(""),
    subject: text("subject"),
    hashtags: text("hashtags").array().notNull().default([]),
    imageUrl: text("image_url"),
    status: postStatus("status").notNull().default("draft"),
    riskLevel: text("risk_level").notNull().default("high"),
    guardrail: jsonb("guardrail").notNull().default({ ok: true, violations: [] }),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    approvedBy: uuid("approved_by"),
    approvedByName: text("approved_by_name"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    externalId: text("external_id"),
    attemptCount: integer("attempt_count").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    lastError: text("last_error"),
    idempotencyKey: text("idempotency_key").notNull().unique().defaultRandom(),
    createdBy: uuid("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("posts_topic_id_idx").on(t.topicId),
    index("posts_status_sched_idx").on(t.status, t.scheduledAt),
    index("posts_channel_sched_idx").on(t.channel, t.scheduledAt),
  ],
);

export const postEvents = pgTable(
  "post_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    event: text("event").notNull(),
    detail: text("detail"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("post_events_post_id_idx").on(t.postId, t.at), index("post_events_at_idx").on(t.at)],
);

export const metrics = pgTable("metrics", {
  id: uuid("id").primaryKey().defaultRandom(),
  postId: uuid("post_id")
    .notNull()
    .references(() => posts.id, { onDelete: "cascade" }),
  source: text("source").notNull().default("manual"),
  views: integer("views"),
  reactions: integer("reactions"),
  clicks: integer("clicks"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

export const alerts = pgTable(
  "alerts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: text("type").notNull(),
    message: text("message").notNull(),
    postId: uuid("post_id").references(() => posts.id, { onDelete: "cascade" }),
    resolved: boolean("resolved").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("alerts_post_id_idx").on(t.postId), index("alerts_open_idx").on(t.resolved, t.createdAt)],
);

export const channelStatus = pgTable("channel_status", {
  channel: text("channel").primaryKey(),
  state: text("state").notNull().default("not_configured"),
  detail: text("detail"),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
});

export const appSettings = pgTable("app_settings", {
  id: integer("id").primaryKey().default(1),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  slots: jsonb("slots").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// --- Phase 3: self-hosted auth ---

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name"),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("login_attempts_email_at_idx").on(t.email, t.at)],
);
