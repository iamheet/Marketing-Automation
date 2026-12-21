import { getSessionFn } from "@/lib/auth.functions";
import type { SessionUser } from "@/lib/types";

export type { SessionUser };

/** The root route's beforeLoad reads the session with this. A failed read falls back to signed
 * out, so public pages still render and the `_authenticated` guard still redirects. */
export async function loadSession(): Promise<SessionUser | null> {
  try {
    return await getSessionFn();
  } catch {
    return null;
  }
}
