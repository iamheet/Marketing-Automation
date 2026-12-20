import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { ChannelBadge } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { generatePostFn } from "@/lib/app.functions";
import { CHANNELS, CHANNEL_META, type Channel } from "@/lib/brand";
import type { Topic } from "@/lib/queries";
import { fmtIST } from "@/lib/time";

export type GenItem = { topicId: string; channel: string; scheduledAt?: string; label?: string };

/** Writes drafts one at a time so each finishes on its own and progress is visible. */
export function useGenerator() {
  const generate = useServerFn(generatePostFn);
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const mutation = useMutation({
    mutationFn: async (items: GenItem[]) => {
      let ready = 0;
      let blocked = 0;
      const errors: string[] = [];
      setProgress({ done: 0, total: items.length });
      for (const [index, item] of items.entries()) {
        try {
          const result = await generate({ data: { topicId: item.topicId, channel: item.channel, ...(item.scheduledAt ? { scheduledAt: item.scheduledAt } : {}) } });
          if (!result.ok) errors.push(result.error);
          else if (result.status === "blocked") blocked++;
          else ready++;
        } catch (error) {
          console.error(error);
          errors.push("A draft could not be written.");
        }
        setProgress({ done: index + 1, total: items.length });
        void queryClient.invalidateQueries();
      }
      return { ready, blocked, errors };
    },
    onSuccess: ({ ready, blocked, errors }) => {
      setProgress(null);
      if (ready > 0) toast.success(`${ready} draft${ready === 1 ? "" : "s"} ready in the Inbox`);
      if (blocked > 0) toast.warning(`${blocked} draft${blocked === 1 ? " was" : "s were"} blocked by the brand check`);
      if (errors[0]) toast.error(errors[0]);
    },
    onError: () => setProgress(null),
  });
  return { run: mutation.mutate, running: mutation.isPending, progress };
}

export function GenerateDialog({ topic, onClose, generator }: { topic: Topic | null; onClose: () => void; generator: ReturnType<typeof useGenerator> }) {
  const [picked, setPicked] = useState<Channel[]>(["telegram", "discord"]);
  return (
    <Dialog open={topic !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rounded-3xl">
        <DialogHeader>
          <DialogTitle>Generate content</DialogTitle>
          <DialogDescription>
            {topic?.code} · {topic?.topic}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {CHANNELS.map((channel) => (
            <label key={channel} className="flex cursor-pointer items-center gap-3 rounded-2xl border border-border bg-background px-3 py-2.5">
              <Checkbox
                checked={picked.includes(channel)}
                onCheckedChange={(on) => setPicked((prev) => (on === true ? [...prev, channel] : prev.filter((c) => c !== channel)))}
              />
              <ChannelBadge channel={channel} />
              <span className="text-xs text-muted-foreground">{CHANNEL_META[channel].publishable ? "Publishes automatically" : "Text draft only"}</span>
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button
            className="rounded-full"
            disabled={picked.length === 0 || generator.running || topic === null}
            onClick={() => {
              if (!topic) return;
              generator.run(picked.map((channel) => ({ topicId: topic.id, channel })));
              onClose();
            }}
          >
            <Sparkles className="size-4" />
            Create {picked.length} draft{picked.length === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export type PlanPreview = { title: string; items: { topicId: string; code: string; topic: string; pillar: string; channel: string; scheduledAt: string }[] };

export function PlanDialog({ plan, onClose, generator }: { plan: PlanPreview | null; onClose: () => void; generator: ReturnType<typeof useGenerator> }) {
  return (
    <Dialog open={plan !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rounded-3xl">
        <DialogHeader>
          <DialogTitle>{plan?.title}</DialogTitle>
          <DialogDescription>These drafts will be written and placed on the suggested slots. Nothing is published until it is approved.</DialogDescription>
        </DialogHeader>
        {plan && plan.items.length === 0 ? (
          <p className="rounded-2xl bg-muted px-4 py-6 text-center text-sm text-muted-foreground">Nothing to add: the slots are already filled.</p>
        ) : (
          <ul className="grid max-h-80 gap-2 overflow-y-auto">
            {plan?.items.map((item) => (
              <li key={`${item.topicId}-${item.channel}`} className="rounded-2xl border border-border bg-background px-3 py-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <ChannelBadge channel={item.channel} />
                  <span className="text-xs text-muted-foreground">{fmtIST(item.scheduledAt)} IST</span>
                </div>
                <p className="mt-1">
                  <span className="font-semibold text-primary">{item.code}</span> {item.topic}
                </p>
                <p className="text-xs text-muted-foreground">{item.pillar}</p>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button
            className="rounded-full"
            disabled={!plan || plan.items.length === 0 || generator.running}
            onClick={() => {
              if (!plan) return;
              generator.run(plan.items.map((i) => ({ topicId: i.topicId, channel: i.channel, scheduledAt: i.scheduledAt })));
              onClose();
            }}
          >
            <Sparkles className="size-4" />
            Write {plan?.items.length ?? 0} drafts
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function GenProgress({ generator }: { generator: ReturnType<typeof useGenerator> }) {
  if (!generator.progress) return null;
  return (
    <p role="status" className="mb-4 rounded-2xl bg-accent px-4 py-2.5 text-sm text-accent-foreground">
      Writing drafts… {generator.progress.done} of {generator.progress.total} done. Keep this page open.
    </p>
  );
}
