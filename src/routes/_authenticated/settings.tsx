import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, Panel, channelLabel, LoadState } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAct } from "@/hooks/use-act";
import { useServerFn } from "@tanstack/react-start";
import { addEditorFn, updateSettingsFn } from "@/lib/app.functions";
import { CHANNELS, LOW_RISK_PILLARS } from "@/lib/brand";
import { useAppData } from "@/lib/queries";
import { DOW_LABELS } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Millet Mama Autopilot" },
      {
        name: "description",
        content: "Auto-approve and posting times for Millet Mama Autopilot.",
      },
      { property: "og:title", content: "Settings — Millet Mama Autopilot" },
      {
        property: "og:description",
        content: "Auto-approve and posting times for Millet Mama Autopilot.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const data = useAppData();
  const update = useAct(useServerFn(updateSettingsFn), "Saved");
  return (
    <>
      <PageHeader title="Settings" lead="All times are Asia/Kolkata (IST)." />
      <LoadState loading={data.loading} error={data.error} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Auto-approve by pillar">
          <ul className="grid gap-3">
            {data.pillars.map((p) => {
              const allowed = LOW_RISK_PILLARS.includes(p.name);
              return (
                <li key={p.name} className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    {p.name}
                    <span className="block text-xs text-muted-foreground">
                      {allowed
                        ? "Only posts with a clean brand check"
                        : "Always needs a human approval"}
                    </span>
                  </span>
                  <Switch
                    aria-label={`Auto-approve ${p.name}`}
                    checked={p.auto_approve}
                    disabled={!allowed || !data.isFounder || update.isPending}
                    onCheckedChange={(on) => update.mutate({ autoApprove: { [p.name]: on } })}
                  />
                </li>
              );
            })}
          </ul>
        </Panel>
        {data.isFounder && <AddEditorPanel />}
        <Panel title="Posting times" className="lg:col-span-2">
          <ul className="grid gap-2 text-sm">
            {CHANNELS.map((channel) => (
              <li key={channel}>
                <span className="font-medium">{channelLabel(channel)}:</span>{" "}
                {(data.slots[channel] ?? [])
                  .map((s) => `${DOW_LABELS[s.dow] ?? ""} ${s.time}`)
                  .join(", ") || "none"}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}

const EDITOR_FIELDS = [
  { key: "name", label: "Name", type: "text" },
  { key: "email", label: "Email", type: "email" },
  { key: "password", label: "Temporary password (at least 10 characters)", type: "password" },
] as const;
const NO_EDITOR = { name: "", email: "", password: "" };

/** Founder-only: the one way to create an account after the first. */
function AddEditorPanel() {
  const [fields, setFields] = useState(NO_EDITOR);
  const add = useAct(useServerFn(addEditorFn), "Editor added");
  return (
    <Panel title="Add editor">
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate(fields, {
            onSuccess: (r) => {
              if (r.ok) setFields(NO_EDITOR);
            },
          });
        }}
      >
        {EDITOR_FIELDS.map(({ key, label, type }) => (
          <div key={key} className="grid gap-1">
            <Label htmlFor={`editor-${key}`}>{label}</Label>
            <Input
              id={`editor-${key}`}
              type={type}
              autoComplete="off"
              required={key !== "name"}
              minLength={key === "password" ? 10 : undefined}
              value={fields[key]}
              onChange={(e) => setFields((f) => ({ ...f, [key]: e.target.value }))}
              className="rounded-xl bg-background"
            />
          </div>
        ))}
        <Button type="submit" className="rounded-full" disabled={add.isPending}>
          Add editor
        </Button>
      </form>
    </Panel>
  );
}
