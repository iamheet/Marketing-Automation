import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { LoadState, PageHeader, Panel, channelLabel } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAct } from "@/hooks/use-act";
import {
  checkChannelsFn,
  sendTestMessageFn,
  updateChannelCredentialsFn,
  updateSettingsFn,
} from "@/lib/app.functions";
import { CHANNELS, CHANNEL_META, LOW_RISK_PILLARS } from "@/lib/brand";
import { channelCredentialStateQuery, useAppData } from "@/lib/queries";
import { DOW_LABELS, fmtIST } from "@/lib/time";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Millet Mama Autopilot" },
      {
        name: "description",
        content: "Auto-approve, posting times and channel connections for Millet Mama Autopilot.",
      },
      { property: "og:title", content: "Settings — Millet Mama Autopilot" },
      {
        property: "og:description",
        content: "Auto-approve, posting times and channel connections for Millet Mama Autopilot.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const data = useAppData();
  const check = useAct(async () => ({ ok: true, ...(await checkNow()) }), "Connections checked");
  const checkNow = useServerFn(checkChannelsFn);
  const update = useAct(useServerFn(updateSettingsFn), "Saved");
  const sendTest = useAct(useServerFn(sendTestMessageFn), (r) =>
    "externalId" in r ? `Test message sent (id ${r.externalId})` : "Sent",
  );
  const savedKeys = useQuery(channelCredentialStateQuery);
  const savedKeySet = new Set(savedKeys.data ?? []);
  return (
    <>
      <PageHeader title="Settings" lead="All times are Asia/Kolkata (IST).">
        <Button
          className="rounded-full"
          disabled={check.isPending}
          onClick={() => check.mutate(undefined)}
        >
          Check connections
        </Button>
      </PageHeader>
      <LoadState loading={data.loading} error={data.error} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Channels">
          <ul className="grid gap-3">
            {CHANNELS.map((channel) => {
              const row = data.channels.find((c) => c.channel === channel);
              const meta = CHANNEL_META[channel];
              const connected = row?.state === "connected";
              return (
                <li key={channel} className="rounded-2xl bg-background px-3 py-2.5 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">
                      {channelLabel(channel)}:{" "}
                      {meta.publishable
                        ? (row?.state ?? "not_configured").replace(/_/g, " ")
                        : "coming soon"}
                    </p>
                    {(channel === "telegram" || channel === "discord") && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="rounded-full"
                        disabled={!connected || sendTest.isPending}
                        onClick={() => sendTest.mutate({ channel })}
                      >
                        Send test message
                      </Button>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {meta.publishable && row?.detail ? `${row.detail} ` : ""}Needs: {meta.needs}
                  </p>
                  {row?.checked_at && (
                    <p className="text-xs text-muted-foreground">
                      Last checked {fmtIST(row.checked_at)} IST
                    </p>
                  )}
                  {(channel === "telegram" || channel === "discord") && (
                    <ChannelKeysEditor
                      channel={channel}
                      saved={savedKeySet}
                      isFounder={data.isFounder}
                    />
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            Keys are stored privately on the server and are never shown here. Only the founder can
            add or replace them, from "Edit keys" on each channel.
          </p>
        </Panel>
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

const CHANNEL_FIELDS: Record<"telegram" | "discord", { key: string; label: string }[]> = {
  telegram: [
    { key: "TELEGRAM_BOT_TOKEN", label: "Bot token" },
    { key: "TELEGRAM_CHAT_ID", label: "Channel ID or @username" },
  ],
  discord: [
    { key: "DISCORD_WEBHOOK_URL", label: "Webhook URL" },
    { key: "DISCORD_BOT_TOKEN", label: "Bot token (optional, for reaction counts)" },
  ],
};

/** Founder-only inline editor for one channel's keys. Blank fields keep whatever is saved. */
function ChannelKeysEditor({
  channel,
  saved,
  isFounder,
}: {
  channel: "telegram" | "discord";
  saved: Set<string>;
  isFounder: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const save = useAct(
    useServerFn(updateChannelCredentialsFn),
    'Saved. Click "Check connections" to confirm it works.',
  );
  if (!isFounder) return null;

  if (!open) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="h-7 rounded-full px-3 text-xs"
        onClick={() => setOpen(true)}
      >
        Edit keys
      </Button>
    );
  }

  return (
    <div className="mt-2 grid gap-2 rounded-xl bg-muted/50 p-3">
      {CHANNEL_FIELDS[channel].map(({ key, label }) => (
        <div key={key} className="grid gap-1">
          <Label htmlFor={key} className="text-xs font-normal text-muted-foreground">
            {label}
            {saved.has(key) ? " — saved" : ""}
          </Label>
          <Input
            id={key}
            type={key.includes("TOKEN") ? "password" : "text"}
            autoComplete="off"
            placeholder={saved.has(key) ? "•••• (leave blank to keep)" : "Not set"}
            value={fields[key] ?? ""}
            onChange={(e) => setFields((f) => ({ ...f, [key]: e.target.value }))}
            className="rounded-lg bg-background text-sm"
          />
        </div>
      ))}
      <div className="flex gap-2 pt-1">
        <Button
          size="sm"
          className="h-7 rounded-full px-3 text-xs"
          disabled={save.isPending}
          onClick={() =>
            save.mutate(fields, {
              onSuccess: (r) => {
                if (r.ok) {
                  setFields({});
                  setOpen(false);
                }
              },
            })
          }
        >
          Save
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 rounded-full px-3 text-xs"
          onClick={() => {
            setFields({});
            setOpen(false);
          }}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
