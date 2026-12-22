// Self-hosted email+password auth, replacing Lovable Auth + Supabase entirely. New code: written
// directly against the `postgres` client (via rawSql), not the Supabase-compatible shim other
// files use — there is no legacy call-shape to preserve here.
import { Algorithm, hash as argon2Hash, verify as argon2Verify } from "@node-rs/argon2";
import { createHash, randomBytes } from "node:crypto";
import { rawSql } from "@/integrations/postgres/client.server";
import type { Role, SessionUser } from "@/lib/types";

export type { Role, SessionUser };

export const SESSION_COOKIE_NAME = "session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
// Argon2id advisory-lock key for "decide if this signup is the first user", so two concurrent
// signups can never both become founder.
const FOUNDER_LOCK_KEY = 726352;

/** httpOnly always; sameSite=lax; secure follows COOKIE_SECURE explicitly, not NODE_ENV — this
 * stays "production" everywhere, including a deploy not yet behind HTTPS, so set COOKIE_SECURE=
 * false only for that temporary case and back to true once TLS terminates in front of the app. */
export function sessionCookieOptions() {
  return {
    httpOnly: true as const,
    sameSite: "lax" as const,
    secure: process.env["COOKIE_SECURE"] !== "false",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}

export async function hashPassword(password: string): Promise<string> {
  return argon2Hash(password, { algorithm: Algorithm.Argon2id });
}

// A real hash of an unguessable string nobody will ever type, so a lookup for an unknown email
// still runs a full argon2 verify — same wall-clock shape as a real wrong-password check, so a
// response's timing can't be used to tell "no such account" from "wrong password".
const DUMMY_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$evOPKhHmPqeZYIw/faneAQ$L3LFpGye023RXeC4ks66uG34kg3ZmpS7eKDMZITmaGk";

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export type SignUpResult = { ok: true; token: string } | { ok: false; error: string };

/** Public signup: only ever creates the first account, which becomes the founder. */
export async function signUp(email: string, name: string, password: string): Promise<SignUpResult> {
  const created = await createAccount(email, name, password, "founder");
  if (!created.ok) return created;
  return { ok: true, token: await createSession(created.userId) };
}

/** How every later account is made. The caller must have checked that a founder is asking. */
export async function addEditor(
  email: string,
  name: string,
  password: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const created = await createAccount(email, name, password, "editor");
  return created.ok ? { ok: true } : created;
}

/** Race-safe: the "does anyone exist yet" check and the insert happen in one transaction under an
 * advisory lock, so two signups that land at the same instant cannot both become founder. */
async function createAccount(
  email: string,
  name: string,
  password: string,
  role: Role,
): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail))
    return { ok: false, error: "Enter a valid email address." };
  if (password.length < 10)
    return { ok: false, error: "Use a password of at least 10 characters." };
  const passwordHash = await hashPassword(password);
  const sql = rawSql();
  try {
    const userId = await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(${FOUNDER_LOCK_KEY})`;
      const counted = await tx<{ count: number }[]>`select count(*)::int as count from users`;
      if (role === "founder" && (counted[0]?.count ?? 0) > 0) return null;
      const [user] = await tx<{ id: string }[]>`
        insert into users (email, name, password_hash) values (${normalizedEmail}, ${name.trim() || null}, ${passwordHash})
        returning id
      `;
      if (!user) throw new Error("Could not create the account.");
      await tx`insert into user_roles (user_id, role) values (${user.id}, ${role})`;
      return user.id;
    });
    if (!userId) return { ok: false, error: "Sign-up is closed. Ask the founder for an account." };
    return { ok: true, userId };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("users_email_key"))
      return { ok: false, error: "An account with that email already exists." };
    console.error("Sign-up failed", message);
    return { ok: false, error: "Could not create the account. Try again." };
  }
}

export type LoginResult = { ok: true; token: string } | { ok: false; error: string };

export async function logIn(
  email: string,
  password: string,
  existingToken?: string,
): Promise<LoginResult> {
  const normalizedEmail = email.trim().toLowerCase();
  const sql = rawSql();
  const [user] = await sql<{ id: string; password_hash: string }[]>`
    select id, password_hash from users where email = ${normalizedEmail}
  `;
  const validPassword = await argon2Verify(user?.password_hash ?? DUMMY_HASH, password).catch(
    () => false,
  );
  if (!user || !validPassword) {
    return { ok: false, error: "Invalid email or password." };
  }

  // Rotate: a fresh session every successful login, and the cookie's previous session (if any)
  // is invalidated rather than left alive alongside the new one.
  if (existingToken) await deleteSessionByToken(existingToken);
  const token = await createSession(user.id);
  return { ok: true, token };
}

export async function createSession(userId: string): Promise<string> {
  const token = newToken();
  const sql = rawSql();
  await sql`
    insert into sessions (user_id, token_hash, expires_at)
    values (${userId}, ${hashToken(token)}, now() + interval '30 days')
  `;
  return token;
}

export async function deleteSessionByToken(token: string): Promise<void> {
  const sql = rawSql();
  await sql`delete from sessions where token_hash = ${hashToken(token)}`;
}

export async function getSessionUser(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const sql = rawSql();
  const [row] = await sql<
    { user_id: string; email: string; name: string | null; role: Role | null }[]
  >`
    select s.user_id, u.email, u.name,
      (select role from user_roles where user_id = u.id order by (role = 'founder') desc limit 1) as role
    from sessions s
    join users u on u.id = s.user_id
    where s.token_hash = ${hashToken(token)} and s.expires_at > now()
  `;
  if (!row || !row.role) return null;
  return { userId: row.user_id, email: row.email, name: row.name, role: row.role };
}

export type TeamMember = { id: string; email: string; name: string | null; role: Role };

/** Whether anyone has ever signed up. Used to decide whether "Create account" should even be
 * offered on the sign-in screen — only for the genuine first-run case, never once a founder
 * account exists, so a public deployment doesn't leave open self-service signup indefinitely. */
export async function anyUserExists(): Promise<boolean> {
  const sql = rawSql();
  const [row] = await sql<{ exists: boolean }[]>`select exists(select 1 from users) as exists`;
  return row?.exists ?? false;
}

export async function listTeam(): Promise<TeamMember[]> {
  const sql = rawSql();
  const rows = await sql<{ id: string; email: string; name: string | null; role: Role }[]>`
    select u.id, u.email, u.name,
      (select role from user_roles where user_id = u.id order by (role = 'founder') desc limit 1) as role
    from users u
    order by u.created_at asc
  `;
  return rows.filter((r) => r.role !== null);
}

export async function setUserRole(userId: string, role: Role): Promise<void> {
  const sql = rawSql();
  await sql`update user_roles set role = ${role} where user_id = ${userId}`;
}
