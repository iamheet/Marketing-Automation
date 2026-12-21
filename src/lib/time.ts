// All scheduling is in Asia/Kolkata (UTC+5:30, no daylight saving).
const IST_MS = 330 * 60_000;
export const DAY_MS = 86_400_000;

/** A number to sort by, from a timestamp that's typed as a string but — once it has gone through
 * a server function — actually arrives as a Date (TanStack Start's serialization preserves rich
 * types, so a Postgres timestamptz column never becomes a plain string on the client). A missing
 * value sorts last. Safe either way `.localeCompare` is not: a Date has no such method. */
export function sortableTime(value: string | Date | null): number {
  return value ? new Date(value).getTime() : Infinity;
}
export type Slot = { dow: number; time: string };
export const DOW_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function istParts(date: Date) {
  const d = new Date(date.getTime() + IST_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), dow: d.getUTCDay(), hh: d.getUTCHours(), mm: d.getUTCMinutes() };
}
export function istToDate(y: number, m: number, d: number, hh = 0, mm = 0): Date {
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - IST_MS);
}
export const istDayKey = (date: Date) => {
  const p = istParts(date);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
};
export function startOfIstDay(date: Date): Date {
  const p = istParts(date);
  return istToDate(p.y, p.m, p.d);
}
/** Monday 00:00 IST of the week that holds the date. */
export function startOfIstWeek(date: Date): Date {
  const p = istParts(date);
  return new Date(istToDate(p.y, p.m, p.d).getTime() - ((p.dow + 6) % 7) * DAY_MS);
}
export function startOfIstMonth(date: Date): Date {
  const p = istParts(date);
  return istToDate(p.y, p.m, 1);
}
export function addIstMonths(date: Date, n: number): Date {
  const p = istParts(date);
  return istToDate(p.y, p.m + n, 1);
}
export function fmtIST(iso: string | Date | null | undefined, style: "full" | "date" | "time" | "short" = "full"): string {
  if (!iso) return "—";
  const date = typeof iso === "string" ? new Date(iso) : iso;
  const opts: Intl.DateTimeFormatOptions =
    style === "date"
      ? { day: "numeric", month: "short", year: "numeric" }
      : style === "time"
        ? { hour: "numeric", minute: "2-digit", hour12: true }
        : style === "short"
          ? { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }
          : { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true };
  return new Intl.DateTimeFormat("en-IN", { ...opts, timeZone: "Asia/Kolkata" }).format(date);
}
/** Value for a datetime-local input, always read as IST. */
export function toIstInput(iso: string | Date | null | undefined): string {
  if (!iso) return "";
  const p = istParts(typeof iso === "string" ? new Date(iso) : iso);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${p.y}-${two(p.m)}-${two(p.d)}T${two(p.hh)}:${two(p.mm)}`;
}
export function fromIstInput(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  return istToDate(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])).toISOString();
}
/** The next free posting slot after a moment; `taken` holds times already used (epoch ms). */
export function nextSlot(slots: Slot[], after: Date, taken: number[] = []): Date {
  const start = startOfIstDay(after);
  for (let day = 0; day < 60; day++) {
    const p = istParts(new Date(start.getTime() + day * DAY_MS));
    const todays = slots.filter((s) => s.dow === p.dow).sort((a, b) => a.time.localeCompare(b.time));
    for (const s of todays) {
      const [hh, mm] = s.time.split(":").map(Number);
      const at = istToDate(p.y, p.m, p.d, hh ?? 10, mm ?? 0);
      if (at.getTime() > after.getTime() + 5 * 60_000 && !taken.includes(at.getTime())) return at;
    }
  }
  return new Date(after.getTime() + DAY_MS);
}
export function parseSlots(json: unknown): Record<string, Slot[]> {
  const out: Record<string, Slot[]> = {};
  if (json && typeof json === "object" && !Array.isArray(json)) {
    for (const [channel, list] of Object.entries(json as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      out[channel] = list.flatMap((s) => {
        const o = s as { dow?: unknown; time?: unknown };
        return typeof o?.dow === "number" && typeof o?.time === "string" ? [{ dow: o.dow, time: o.time }] : [];
      });
    }
  }
  return out;
}
