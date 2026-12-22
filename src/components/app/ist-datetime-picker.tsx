// A custom date + 12-hour time picker. Replaces the native <input type="datetime-local">, whose
// displayed format (24-hour, on a system set to one) is drawn by the browser/OS locale — there is
// no hour12/Intl.DateTimeFormat setting in our own code that can reach it, since we never draw
// that widget ourselves. The date portion keeps a native <input type="date">: no AM/PM ambiguity
// there, so no reason to replace it. value/onChange still use the same "YYYY-MM-DDTHH:mm" (IST
// wall-clock) string every other caller already works with (time.ts's toIstInput/fromIstInput) —
// only this component's own internals know it's built from three separate controls.
import { cn } from "@/lib/utils";

const HOURS_12 = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);

function parse(value: string): { date: string; h24: number; minute: number } {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) {
    const now = new Date();
    return { date: "", h24: now.getHours(), minute: now.getMinutes() };
  }
  return { date: m[1] ?? "", h24: Number(m[2] ?? 0), minute: Number(m[3] ?? 0) };
}
function toHour12(h24: number): { hour: number; period: "AM" | "PM" } {
  return { hour: h24 % 12 === 0 ? 12 : h24 % 12, period: h24 >= 12 ? "PM" : "AM" };
}
function toHour24(hour12: number, period: "AM" | "PM"): number {
  if (period === "AM") return hour12 === 12 ? 0 : hour12;
  return hour12 === 12 ? 12 : hour12 + 12;
}
function todayStr(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

export function IstDateTimePicker({
  id,
  value,
  onChange,
  className,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const { date, h24, minute } = parse(value);
  const { hour, period } = toHour12(h24);
  const today = todayStr();
  const isToday = date === today;
  const now = new Date();

  const set = (next: { date?: string; h24?: number; minute?: number }) => {
    const merged = { date, h24, minute, ...next };
    if (!merged.date) return;
    onChange(
      `${merged.date}T${String(merged.h24).padStart(2, "0")}:${String(merged.minute).padStart(2, "0")}`,
    );
  };

  const controlClass =
    "h-9 rounded-md border border-input bg-transparent px-2 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      <input
        id={id}
        type="date"
        min={today}
        value={date}
        onChange={(e) => set({ date: e.target.value })}
        className={cn(controlClass, "px-3")}
      />
      <select
        aria-label="Hour"
        className={controlClass}
        value={hour}
        onChange={(e) => set({ h24: toHour24(Number(e.target.value), period) })}
      >
        {HOURS_12.map((h) => (
          <option key={h} value={h} disabled={isToday && toHour24(h, period) < now.getHours()}>
            {h}
          </option>
        ))}
      </select>
      <select
        aria-label="Minute"
        className={controlClass}
        value={minute}
        onChange={(e) => set({ minute: Number(e.target.value) })}
      >
        {MINUTES.map((m) => (
          <option
            key={m}
            value={m}
            disabled={isToday && h24 === now.getHours() && m < now.getMinutes()}
          >
            {String(m).padStart(2, "0")}
          </option>
        ))}
      </select>
      <select
        aria-label="AM or PM"
        className={controlClass}
        value={period}
        onChange={(e) => set({ h24: toHour24(hour, e.target.value as "AM" | "PM") })}
      >
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </select>
    </div>
  );
}
