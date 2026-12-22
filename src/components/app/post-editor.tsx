import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, RefreshCw, RotateCcw, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { ChannelBadge, RiskBadge, StatusBadge, channelColor, channelLabel } from "@/components/app/bits";
import { IstDateTimePicker } from "@/components/app/ist-datetime-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAct } from "@/hooks/use-act";
import { approvePostFn, generatePostFn, markPostedFn, rejectPostFn, reschedulePostFn, retryPostFn, savePostFn } from "@/lib/app.functions";
import { CHANNEL_META, MAX_ATTEMPTS, composeText, isChannel } from "@/lib/brand";
import { checkPost, wordCount, type Violation } from "@/lib/guardrail";
import { guardOf, type Post, type Product } from "@/lib/queries";
import { fmtIST, fromIstInput, nextSlot, toIstInput, type Slot } from "@/lib/time";

/** The post text with every flagged phrase marked. */
function Highlighted({ text, violations }: { text: string; violations: Violation[] }) {
  const ranges = violations
    .flatMap((v) => (v.start !== undefined && v.end !== undefined ? [{ start: v.start, end: v.end, message: v.message }] : []))
    .sort((a, b) => a.start - b.start);
  const parts: ReactNode[] = [];
  let at = 0;
  ranges.forEach((r, i) => {
    if (r.start < at) return;
    parts.push(text.slice(at, r.start));
    parts.push(
      <mark key={i} title={r.message} className="rounded bg-destructive/20 px-0.5 text-destructive underline decoration-wavy underline-offset-2">
        {text.slice(r.start, r.end)}
      </mark>,
    );
    at = r.end;
  });
  parts.push(text.slice(at));
  return <>{parts}</>;
}

export function PostEditor({ post, products, slots, role }: { post: Post; products: Product[]; slots: Record<string, Slot[]>; role: string }) {
  const channel = isChannel(post.channel) ? post.channel : "telegram";
  const meta = CHANNEL_META[channel];
  const [body, setBody] = useState(post.body);
  const [subject, setSubject] = useState(post.subject ?? "");
  const [tags, setTags] = useState(post.hashtags.join(" "));
  const [imageUrl, setImageUrl] = useState(post.image_url ?? "");
  const [when, setWhen] = useState(() => toIstInput(post.scheduled_at ?? nextSlot(slots[channel] ?? [], new Date())));

  const hashtags = useMemo(() => tags.split(/[\s,]+/).map((t) => t.replace(/^#+/, "")).filter(Boolean), [tags]);
  const dirty = body !== post.body || subject !== (post.subject ?? "") || hashtags.join(" ") !== post.hashtags.join(" ") || imageUrl !== (post.image_url ?? "");
  const saved = guardOf(post);
  const live = useMemo(() => {
    const local = checkPost({ channel, body, subject, hashtags, pillar: post.topic?.pillar ?? null, products });
    // The 1-offer-per-week rule needs the calendar, so it comes from the last server check.
    const fromServer = saved.violations.filter((v) => v.rule === "offer_limit");
    const violations = [...local.violations, ...fromServer];
    return { ok: !violations.some((v) => v.severity === "block"), violations };
  }, [channel, body, subject, hashtags, post.topic?.pillar, products, saved.violations]);
  const messages = [...new Map(live.violations.map((v) => [v.message, v])).values()];

  const locked = post.status === "publishing" || post.status === "published";
  const save = useAct(useServerFn(savePostFn), (r) => ("status" in r && r.status === "blocked" ? "Saved, but still blocked" : "Saved"));
  const approve = useAct(useServerFn(approvePostFn), (r) => ("status" in r && r.status === "scheduled" ? "Approved and scheduled" : "Approved"));
  const reject = useAct(useServerFn(rejectPostFn), "Sent back to drafts");
  const move = useAct(useServerFn(reschedulePostFn), "Moved");
  const retry = useAct(useServerFn(retryPostFn), "Retrying now");
  const posted = useAct(useServerFn(markPostedFn), "Marked as posted");
  const regenerate = useAct(useServerFn(generatePostFn), "New draft written");
  const busy = [save, approve, reject, move, retry, posted, regenerate].some((m) => m.isPending);

  const whenIso = fromIstInput(when);
  const editorBlocked = role !== "founder" && post.risk_level === "high";
  const canApprove = ["needs_review", "draft"].includes(post.status) && live.ok && !dirty && !editorBlocked && whenIso !== null;
  const preview = composeText(body, hashtags);

  return (
    <article className="rounded-3xl border border-border bg-card p-4 shadow-soft sm:p-5">
      <header className="flex flex-wrap items-center gap-2">
        <ChannelBadge channel={post.channel} />
        <StatusBadge status={post.status} />
        <RiskBadge risk={post.risk_level} />
        <span className="text-xs text-muted-foreground">{post.topic?.pillar}</span>
      </header>
      <h3 className="mt-2 text-lg leading-snug font-semibold">
        <span className="text-primary">{post.topic?.code}</span> {post.topic?.topic}
      </h3>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          {channel === "email" && (
            <div className="grid gap-1.5">
              <Label htmlFor={`subject-${post.id}`}>Subject ({subject.length}/50)</Label>
              <Input id={`subject-${post.id}`} value={subject} disabled={locked} onChange={(e) => setSubject(e.target.value)} className="rounded-xl bg-background" />
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor={`body-${post.id}`}>
              Text ({wordCount(body)} words, {body.length} characters)
            </Label>
            <Textarea id={`body-${post.id}`} value={body} disabled={locked} rows={channel === "linkedin" || channel === "email" ? 12 : 6} onChange={(e) => setBody(e.target.value)} className="rounded-xl bg-background" />
          </div>
          {channel !== "email" && (
            <div className="grid gap-1.5">
              <Label htmlFor={`tags-${post.id}`}>Hashtags (space separated)</Label>
              <Input id={`tags-${post.id}`} value={tags} disabled={locked} onChange={(e) => setTags(e.target.value)} className="rounded-xl bg-background" />
            </div>
          )}
          {meta.publishable && (
            <div className="grid gap-1.5">
              <Label htmlFor={`image-${post.id}`}>Image link (optional)</Label>
              <Input id={`image-${post.id}`} value={imageUrl} disabled={locked} placeholder="https://…" onChange={(e) => setImageUrl(e.target.value)} className="rounded-xl bg-background" />
            </div>
          )}
        </div>

        <div className="space-y-3">
          <div className={`rounded-2xl px-3 py-2.5 text-sm ${live.ok ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"}`}>
            <p className="flex items-center gap-2 font-semibold">
              {live.ok ? <ShieldCheck className="size-4" /> : <ShieldAlert className="size-4" />}
              {live.ok ? (messages.length > 0 ? "Brand check passed with a note" : "Brand check passed") : "Blocked by the brand check"}
            </p>
            {messages.length > 0 && (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs">
                {messages.map((v) => (
                  <li key={v.message} className={v.severity === "warn" ? "text-warning-foreground" : ""}>
                    {v.message}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">How it will look on {channelLabel(channel)}</p>
            <div className="rounded-2xl border border-border bg-background p-3" style={{ borderLeft: `4px solid ${channelColor(channel)}` }}>
              <p className="text-xs font-semibold" style={{ color: channelColor(channel) }}>
                Millet Mama
              </p>
              {channel === "email" && <p className="mt-1 text-sm font-semibold">{subject || "(no subject)"}</p>}
              <p className="mt-1 text-sm leading-relaxed break-words whitespace-pre-wrap">
                <Highlighted text={body} violations={live.violations.filter((v) => v.field === "body")} />
                {preview.length > body.trim().length && <span className="text-primary">{preview.slice(body.trim().length)}</span>}
              </p>
              {imageUrl && <p className="mt-2 truncate text-xs text-muted-foreground">Image: {imageUrl}</p>}
            </div>
          </div>
        </div>
      </div>

      {post.status === "failed" && (
        <div className="mt-4 rounded-2xl bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
          <p className="font-semibold">
            Failed after {post.attempt_count} of {MAX_ATTEMPTS} attempts
          </p>
          <p>{post.last_error}</p>
          <p className="mt-1 text-xs">
            If a channel key stopped working, replace it first:{" "}
            <Link to="/settings" className="font-semibold underline">
              Reconnect channel
            </Link>
          </p>
        </div>
      )}
      {(post.status === "published" || post.status === "publishing") && (
        <p className="mt-4 text-sm text-muted-foreground">
          {post.status === "published" ? `Published ${fmtIST(post.published_at)} IST` : "Going out now…"}
          {post.external_id && post.external_id !== "manual" ? ` · message ${post.external_id}` : ""}
        </p>
      )}

      {!locked && (
        <footer className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:flex-wrap sm:items-end">
          {post.status !== "failed" && (
            <div className="grid gap-1.5">
              <Label htmlFor={`when-${post.id}`}>{meta.publishable ? "Publish at (IST)" : "Planned for (IST)"}</Label>
              <IstDateTimePicker id={`when-${post.id}`} value={when} onChange={setWhen} />
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {dirty && (
              <Button className="rounded-full" disabled={busy} onClick={() => save.mutate({ postId: post.id, body, subject, hashtags, imageUrl })}>
                Save changes
              </Button>
            )}
            {["needs_review", "draft", "blocked"].includes(post.status) && (
              <Button className="rounded-full" disabled={busy || !canApprove} onClick={() => whenIso && approve.mutate({ postId: post.id, scheduledAt: whenIso })}>
                <Check className="size-4" />
                {meta.publishable ? "Approve & schedule" : "Approve draft"}
              </Button>
            )}
            {post.status === "scheduled" && !dirty && (
              <Button variant="secondary" className="rounded-full" disabled={busy || whenIso === null || whenIso === post.scheduled_at} onClick={() => whenIso && move.mutate({ postId: post.id, scheduledAt: whenIso })}>
                Move to this time
              </Button>
            )}
            {post.status === "failed" && (
              <Button className="rounded-full" disabled={busy} onClick={() => retry.mutate({ postId: post.id })}>
                <RotateCcw className="size-4" />
                Retry now
              </Button>
            )}
            {post.status === "approved" && (
              <>
                <Button
                  variant="secondary"
                  className="rounded-full"
                  onClick={() => {
                    void navigator.clipboard.writeText(channel === "email" ? `${subject}\n\n${preview}` : preview);
                    toast.success("Text copied");
                  }}
                >
                  <Copy className="size-4" />
                  Copy text
                </Button>
                <Button className="rounded-full" disabled={busy} onClick={() => posted.mutate({ postId: post.id })}>
                  Mark as posted
                </Button>
              </>
            )}
            {post.status !== "scheduled" && !locked && (
              <Button variant="outline" className="rounded-full" disabled={busy} onClick={() => regenerate.mutate({ topicId: post.topic_id, channel: post.channel, postId: post.id })}>
                <RefreshCw className={`size-4 ${regenerate.isPending ? "animate-spin" : ""}`} />
                {regenerate.isPending ? "Writing…" : "Regenerate"}
              </Button>
            )}
            {post.status !== "draft" && (
              <Button variant="ghost" className="rounded-full text-destructive" disabled={busy} onClick={() => reject.mutate({ postId: post.id })}>
                <X className="size-4" />
                {post.status === "scheduled" ? "Unschedule" : "Reject"}
              </Button>
            )}
          </div>
          <p className="w-full text-xs text-muted-foreground">
            {editorBlocked && ["needs_review", "draft"].includes(post.status)
              ? "High-risk post: only the founder can approve it."
              : dirty
                ? "Save your changes before approving. Edited posts always go back to review."
                : post.status === "scheduled"
                  ? `Scheduled for ${fmtIST(post.scheduled_at)} IST${post.approved_by_name ? `, approved by ${post.approved_by_name}` : ""}.`
                  : !meta.publishable
                    ? `${meta.label} is not connected, so approving keeps this as a ready-to-copy draft.`
                    : ""}
          </p>
        </footer>
      )}
    </article>
  );
}
