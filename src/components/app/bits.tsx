import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { CHANNEL_META, isChannel } from "@/lib/brand";
import type { Pillar, Post } from "@/lib/queries";
import { cn } from "@/lib/utils";

export const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  needs_review: "Needs review",
  approved: "Approved",
  scheduled: "Scheduled",
  publishing: "Publishing",
  published: "Published",
  failed: "Failed",
  blocked: "Blocked",
};
const STATUS_CLASS: Record<string, string> = {
  draft: "bg-muted text-muted-foreground",
  needs_review: "bg-warning/25 text-warning-foreground",
  approved: "bg-accent text-accent-foreground",
  scheduled: "bg-primary/15 text-primary",
  publishing: "bg-primary/25 text-primary",
  published: "bg-success/15 text-success",
  failed: "bg-destructive/15 text-destructive",
  blocked: "bg-destructive text-destructive-foreground",
};
const pill = "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap";

export function StatusBadge({ status }: { status: string }) {
  return <span className={cn(pill, STATUS_CLASS[status] ?? "bg-muted")}>{STATUS_LABEL[status] ?? status}</span>;
}
export const channelLabel = (channel: string) => (isChannel(channel) ? CHANNEL_META[channel].label : channel);
export const channelColor = (channel: string) => `var(--ch-${channel})`;

export function ChannelBadge({ channel }: { channel: string }) {
  return (
    <span className={cn(pill, "bg-card border border-border")}>
      <span className="size-2 rounded-full" style={{ backgroundColor: channelColor(channel) }} />
      {channelLabel(channel)}
    </span>
  );
}
export function RiskBadge({ risk }: { risk: string }) {
  const cls = risk === "low" ? "bg-success/15 text-success" : risk === "medium" ? "bg-warning/25 text-warning-foreground" : "bg-destructive/15 text-destructive";
  return <span className={cn(pill, cls)}>{risk} risk</span>;
}
export function PageHeader({ title, lead, children }: { title: string; lead?: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-3xl font-semibold text-foreground">{title}</h1>
        {lead && <p className="mt-1 text-sm text-muted-foreground">{lead}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
export function Panel({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-3xl border border-border bg-card p-5 shadow-soft", className)}>
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-lg font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl bg-muted px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>;
}
export function LoadState({ loading, error }: { loading: boolean; error: Error | null }) {
  if (error) {
    return (
      <p role="alert" className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
        Could not load your data. Refresh the page to try again.
      </p>
    );
  }
  return loading ? <p className="text-sm text-muted-foreground">Loading…</p> : null;
}

const COUNTED = ["needs_review", "approved", "scheduled", "publishing", "published"];
export function pillarMix(posts: Post[], pillars: Pillar[]) {
  const counted = posts.filter((p) => COUNTED.includes(p.status) && p.topic);
  const total = counted.length;
  return pillars.map((pillar, index) => {
    const count = counted.filter((p) => p.topic?.pillar === pillar.name).length;
    const share = total === 0 ? 0 : Math.round((count / total) * 100);
    return { name: pillar.name, target: pillar.target_share_percent, count, share, total, color: `var(--chart-${(index % 5) + 1})` };
  });
}

/** Stacked bar of the month's pillar mix against the targets, with a non-blocking drift warning. */
export function PillarMixBar({ posts, pillars }: { posts: Post[]; pillars: Pillar[] }) {
  const mix = pillarMix(posts, pillars);
  const total = mix[0]?.total ?? 0;
  const drift = total >= 4 ? mix.filter((m) => Math.abs(m.share - m.target) > 10) : [];
  const bar = (key: "share" | "target") => (
    <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
      {mix.map((m) => (
        <div key={m.name} title={`${m.name}: ${m[key]}%`} style={{ width: `${m[key]}%`, backgroundColor: m.color }} />
      ))}
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
        <span>Actual</span>
        {total === 0 ? <div className="h-3 rounded-full bg-muted" /> : bar("share")}
        <span>Target</span>
        {bar("target")}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {mix.map((m) => (
          <li key={m.name} className="flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ backgroundColor: m.color }} />
            <span className="text-foreground">{m.name}</span>
            <span className="text-muted-foreground">
              {m.share}% / {m.target}%
            </span>
          </li>
        ))}
      </ul>
      {drift.length > 0 && (
        <p className="flex items-start gap-2 rounded-2xl bg-warning/20 px-3 py-2 text-xs text-warning-foreground">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Mix is drifting: {drift.map((m) => `${m.name} is at ${m.share}% (target ${m.target}%)`).join("; ")}. This is only a heads-up.
          </span>
        </p>
      )}
    </div>
  );
}
