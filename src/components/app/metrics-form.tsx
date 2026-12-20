import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAct } from "@/hooks/use-act";
import { saveMetricsFn } from "@/lib/app.functions";
import type { Metric } from "@/lib/queries";

const toNumber = (value: string) => (value.trim() === "" ? null : Math.max(0, Math.floor(Number(value)) || 0));

/** Numbers the founder types in by hand, kept apart from anything a channel reports. */
export function MetricsForm({ postId, manual }: { postId: string; manual: Metric | undefined }) {
  const [views, setViews] = useState(manual?.views?.toString() ?? "");
  const [reactions, setReactions] = useState(manual?.reactions?.toString() ?? "");
  const [clicks, setClicks] = useState(manual?.clicks?.toString() ?? "");
  const save = useAct(useServerFn(saveMetricsFn), "Numbers saved");
  const field = (label: string, value: string, set: (v: string) => void) => (
    <label className="grid gap-1 text-xs text-muted-foreground">
      {label}
      <Input inputMode="numeric" value={value} onChange={(e) => set(e.target.value.replace(/[^\d]/g, ""))} className="h-8 w-20 rounded-full bg-background" />
    </label>
  );
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ postId, views: toNumber(views), reactions: toNumber(reactions), clicks: toNumber(clicks) });
      }}
    >
      {field("Views", views, setViews)}
      {field("Likes", reactions, setReactions)}
      {field("Clicks", clicks, setClicks)}
      <Button type="submit" size="sm" variant="secondary" className="rounded-full" disabled={save.isPending}>
        Save numbers
      </Button>
    </form>
  );
}
