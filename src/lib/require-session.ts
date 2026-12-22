// Not named *.server.ts on purpose, matching the generated auth-middleware.ts this replaced:
// a middleware's `.server(...)` callback is already stripped from the client bundle by
// TanStack's own compiler, but the middleware *reference* itself (unlike a plain handler) still
// has to resolve in client code too — so the file holding it can't itself be import-protected.
// The actual session/DB logic stays in auth.server.ts and is reached only through this lazy,
// dynamic import, which keeps the protected module out of the static client import graph.
import { createMiddleware } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";

const authModules = import.meta.glob("/src/lib/auth.server.ts");
const loadAuth = authModules["/src/lib/auth.server.ts"];

/** Every server function that touches app data goes through this. Unauthenticated (missing,
 * expired or unknown session cookie) calls reject rather than resolve. */
export const requireSession = createMiddleware({ type: "function" }).server(async ({ next }) => {
  if (!loadAuth) throw new Error("Unauthorized: sign in to do that.");
  const { SESSION_COOKIE_NAME, getSessionUser } =
    (await loadAuth()) as typeof import("@/lib/auth.server");
  const token = getCookie(SESSION_COOKIE_NAME);
  const user = await getSessionUser(token);
  if (!user) throw new Error("Unauthorized: sign in to do that.");
  return next({ context: { user } });
});
