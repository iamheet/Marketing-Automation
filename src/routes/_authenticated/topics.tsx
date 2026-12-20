import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarPlus, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { Empty, LoadState, PageHeader } from "@/components/app/bits";
import { GenProgress, GenerateDialog, PlanDialog, useGenerator, type PlanPreview } from "@/components/app/generate";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAct } from "@/hooks/use-act";
import { addTopicFn, planWeekFn } from "@/lib/app.functions";
import { useAppData, type Topic } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/topics")({
  validateSearch: z.object({ pillar: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Topics — Millet Mama Autopilot" },
      { name: "description", content: "Millet Mama's topic bank by pillar, with one-click draft generation and a weekly plan." },
      { property: "og:title", content: "Topics — Millet Mama Autopilot" },
      { property: "og:description", content: "Millet Mama's topic bank by pillar, with one-click draft generation and a weekly plan." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Topics,
});

const TOPIC_STATUS: Record<string, string> = { new: "Not used yet", drafted: "Drafted", published: "Published" };

function Topics() {
  const data = useAppData();
  const { pillar } = Route.useSearch();
  const navigate = Route.useNavigate();
  const generator = useGenerator();
  const [target, setTarget] = useState<Topic | null>(null);
  const [plan, setPlan] = useState<PlanPreview | null>(null);
  const [adding, setAdding] = useState(false);
  const [newPillar, setNewPillar] = useState("");
  const [newTopic, setNewTopic] = useState("");

  const planWeek = useServerFn(planWeekFn);
  const weekPlan = useMutation({
    mutationFn: () => planWeek(),
    onSuccess: (r) => (r.ok ? setPlan({ title: "Week plan", items: r.items }) : toast.error(r.error)),
    onError: () => toast.error("Could not build the plan. Try again."),
  });
  const addTopic = useAct(useServerFn(addTopicFn), (r) => ("code" in r ? `Topic ${r.code} added` : "Topic added"));

  const shown = data.topics.filter((t) => !pillar || t.pillar === pillar);
  const filter = (name: string | undefined, label: string) => (
    <button
      key={label}
      type="button"
      onClick={() => void navigate({ to: ".", search: name ? { pillar: name } : {} })}
      className={`rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${pillar === name ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground hover:bg-accent"}`}
    >
      {label}
    </button>
  );

  return (
    <>
      <PageHeader title="Topics" lead="Pick a topic and get one draft per channel.">
        <Button variant="outline" className="rounded-full" onClick={() => setAdding(true)}>
          <Plus className="size-4" />
          Add topic
        </Button>
        <Button className="rounded-full" disabled={weekPlan.isPending || generator.running} onClick={() => weekPlan.mutate()}>
          <CalendarPlus className="size-4" />
          Generate week plan
        </Button>
      </PageHeader>
      <LoadState loading={data.loading} error={data.error} />
      <GenProgress generator={generator} />

      <div className="mb-4 flex flex-wrap gap-2">
        {filter(undefined, "All pillars")}
        {data.pillars.map((p) => filter(p.name, p.name))}
      </div>

      {shown.length === 0 && !data.loading ? (
        <Empty>No topics in this pillar yet.</Empty>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {shown.map((topic) => {
            const posts = data.posts.filter((p) => p.topic_id === topic.id);
            return (
              <li key={topic.id} className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-4 shadow-soft">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-primary px-2 py-0.5 font-semibold text-primary-foreground">{topic.code}</span>
                  <span className="rounded-full bg-secondary px-2 py-0.5 font-medium text-secondary-foreground">{topic.pillar}</span>
                  <span className="text-muted-foreground">
                    {TOPIC_STATUS[topic.status] ?? topic.status}
                    {posts.length > 0 ? ` · ${posts.length} post${posts.length === 1 ? "" : "s"}` : ""}
                  </span>
                </div>
                <p className="min-w-0 flex-1 text-sm leading-relaxed">{topic.topic}</p>
                <Button variant="secondary" size="sm" className="self-start rounded-full" disabled={generator.running} onClick={() => setTarget(topic)}>
                  <Sparkles className="size-4" />
                  Generate content
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <GenerateDialog topic={target} onClose={() => setTarget(null)} generator={generator} />
      <PlanDialog plan={plan} onClose={() => setPlan(null)} generator={generator} />

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="rounded-3xl">
          <DialogHeader>
            <DialogTitle>Add a topic</DialogTitle>
            <DialogDescription>It gets the next topic code and appears in the list right away.</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              addTopic.mutate(
                { pillar: newPillar, topic: newTopic },
                {
                  onSuccess: (r) => {
                    if (!r.ok) return;
                    setAdding(false);
                    setNewTopic("");
                  },
                },
              );
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="new-pillar">Pillar</Label>
              <Select value={newPillar} onValueChange={setNewPillar}>
                <SelectTrigger id="new-pillar" className="rounded-xl bg-background">
                  <SelectValue placeholder="Choose a pillar" />
                </SelectTrigger>
                <SelectContent>
                  {data.pillars.map((p) => (
                    <SelectItem key={p.name} value={p.name}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="new-topic">Topic</Label>
              <Textarea id="new-topic" value={newTopic} onChange={(e) => setNewTopic(e.target.value)} rows={3} className="rounded-xl bg-background" placeholder="What is the post about?" />
            </div>
            <DialogFooter>
              <Button type="submit" className="rounded-full" disabled={addTopic.isPending || newPillar === "" || newTopic.trim().length < 3}>
                Add topic
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
