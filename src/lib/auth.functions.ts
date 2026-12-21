// The only server functions a signed-out visitor can call: sign up, log in, log out, and read
// the current session. Everything else in app.functions.ts requires requireSession.
import { createServerFn } from "@tanstack/react-start";
import { deleteCookie, getCookie, setCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import {
  SESSION_COOKIE_NAME,
  anyUserExists,
  deleteSessionByToken,
  getSessionUser,
  logIn,
  sessionCookieOptions,
  signUp,
} from "@/lib/auth.server";

export const signUpFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        email: z.string().trim().min(3).max(200),
        name: z.string().trim().max(100),
        password: z.string().min(10).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const result = await signUp(data.email, data.name, data.password);
    if (!result.ok) return result;
    setCookie(SESSION_COOKIE_NAME, result.token, sessionCookieOptions());
    return { ok: true };
  });

export const logInFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({ email: z.string().trim().min(3).max(200), password: z.string().min(1).max(200) })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const existingToken = getCookie(SESSION_COOKIE_NAME);
    const result = await logIn(data.email, data.password, existingToken);
    if (!result.ok) return result;
    setCookie(SESSION_COOKIE_NAME, result.token, sessionCookieOptions());
    return { ok: true };
  });

export const logOutFn = createServerFn({ method: "POST" }).handler(async () => {
  const token = getCookie(SESSION_COOKIE_NAME);
  if (token) await deleteSessionByToken(token);
  deleteCookie(SESSION_COOKIE_NAME, { path: "/" });
  return { ok: true };
});

/** Used by the root route's loader and by nothing else — never throws for a signed-out visitor. */
export const getSessionFn = createServerFn({ method: "GET" }).handler(async () => {
  const token = getCookie(SESSION_COOKIE_NAME);
  return getSessionUser(token);
});

/** Used by the sign-in screen alone, to decide whether "Create account" is offered at all —
 * true first-run bootstrap only, never once a founder account already exists. */
export const canSignUpFn = createServerFn({ method: "GET" }).handler(async () => {
  return !(await anyUserExists());
});
