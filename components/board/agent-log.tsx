"use client";

import { useState } from "react";
import {
  Brain,
  ChevronRight,
  Info,
  ListTree,
  LoaderCircle,
  MessageSquareText,
  Network,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { SUBAGENT_STATUS_LABELS } from "@/lib/subagents";
import { type StepAction, type SubagentChange, type TimelineItem, type ToolAction, parseToolCall } from "@/lib/run-log";
import type { RunEvent, RunStatus } from "@/lib/types";
import { formatDateTime, formatDuration } from "@/components/board/format";
import { AttachmentStrip, RichText } from "@/components/board/rich-text";
import { SubagentStatusIcon, subagentAnchor } from "@/components/board/run-agents";
import { ACTIVITY_ICON } from "@/components/activity/activity-icons";
import { toolActivityKind } from "@/components/activity/activity";

/** A step with more actions than this shows only `ACTIONS_PEEK` of them until expanded. */
const ACTIONS_INLINE = 5;
const ACTIONS_PEEK = 3;
/** Text longer than this (or with more lines than its clamp) gets a "Show more" toggle. */
const CLAMP_CHARS = 220;
/** Tools whose recorded detail is code (a shell command) rather than prose. */
const CODE_TOOLS: Record<string, true> = { bash: true };

/**
 * Monospace output in the raw view wraps by default; with wrapping off it keeps its lines and
 * the timeline scrolls sideways inside its own box (driven by `data-wrap` on `group/log`).
 */
export const MONO_WRAP =
  "whitespace-pre-wrap break-all group-data-[wrap=false]/log:whitespace-pre group-data-[wrap=false]/log:break-normal";

const RUN_STATUS: Record<RunStatus, { label: string; className: string }> = {
  running: {
    label: "Running",
    className: "bg-primary/10 text-primary dark:bg-primary/15",
  },
  succeeded: {
    label: "Succeeded",
    className: "bg-success/10 text-success dark:bg-success/15",
  },
  failed: { label: "Failed", className: "bg-destructive/10 text-destructive dark:bg-destructive/20" },
  aborted: { label: "Stopped", className: "bg-muted text-muted-foreground" },
};

export function RunStatusBadge({ status }: { status: RunStatus }) {
  const { label, className } = RUN_STATUS[status];
  return (
    <Badge className={cn("gap-1", className)}>
      {status === "running" && <LoaderCircle className="animate-spin" />}
      {label}
    </Badge>
  );
}

/** Prose clamped to a few lines, with a toggle when there is more to read. */
function ClampText({ text, lines = 3, className }: { text: string; lines?: 2 | 3; className?: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > CLAMP_CHARS || text.split("\n").length > lines;
  return (
    <div className={cn("min-w-0", className)}>
      <p
        className={cn(
          "whitespace-pre-wrap break-words",
          !open && long && (lines === 2 ? "line-clamp-2" : "line-clamp-3"),
        )}
      >
        {text}
      </p>
      <AttachmentStrip text={text} />
      {long && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="relative mt-0.5 text-xs font-medium text-muted-foreground outline-none after:absolute after:-inset-2 hover:text-foreground focus-visible:underline"
        >
          {open ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

/** Time into the run ("3m 05s"), with the wall-clock time as tooltip. */
function Offset({ at, start }: { at: string; start: string }) {
  return (
    <time
      dateTime={at}
      title={formatDateTime(at)}
      className="shrink-0 font-mono text-[11px] text-muted-foreground/80 tabular-nums"
    >
      {formatDuration(new Date(at).getTime() - new Date(start).getTime())}
    </time>
  );
}

/** One event as recorded, for the raw view. */
export function RawEventLine({ event }: { event: RunEvent }) {
  switch (event.kind) {
    case "status":
      return (
        <div className="flex items-center gap-3 py-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          <span className="h-px flex-1 bg-border" />
          <span className="max-w-[75%] text-center break-words">{event.text}</span>
          <span className="h-px flex-1 bg-border" />
        </div>
      );
    case "thinking":
      return (
        <details className="group text-xs text-muted-foreground">
          <summary className="relative inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 italic select-none after:absolute after:-inset-y-1.5 after:inset-x-0 [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
            <Brain className="size-3.5" />
            Thinking
          </summary>
          <div className="mt-1 ml-1.5 border-l-2 pl-3 leading-relaxed whitespace-pre-wrap italic break-words">
            {event.text}
            <AttachmentStrip text={event.text} />
          </div>
        </details>
      );
    case "tool":
    case "agent":
      return (
        <div>
          <div className={cn("font-mono text-xs leading-relaxed text-muted-foreground", MONO_WRAP)}>{event.text}</div>
          <AttachmentStrip text={event.text} />
        </div>
      );
    case "error":
      return (
        <div
          className={cn(
            "rounded-md bg-destructive/10 px-2.5 py-1.5 font-mono text-xs leading-relaxed text-destructive dark:bg-destructive/20",
            MONO_WRAP,
            "break-words group-data-[wrap=false]/log:w-max group-data-[wrap=false]/log:min-w-full",
          )}
        >
          {event.text}
          <AttachmentStrip text={event.text} />
        </div>
      );
    default:
      return <RichText text={event.text} className="text-sm leading-relaxed" />;
  }
}

/**
 * One tool call: what it was for (its intent, else what it touched) on one line; tap it for the
 * exact command or arguments and the error of a failed call.
 */
function ToolActionRow({ action }: { action: ToolAction }) {
  const { name, detail, intent } = action.call;
  const kind = toolActivityKind(name);
  const Icon = ACTIVITY_ICON[kind.icon];
  const failed = action.error !== undefined;
  const codeDetail = detail !== undefined && (CODE_TOOLS[name] === true || detail.startsWith("{"));
  const title = intent ?? detail ?? kind.label;
  const titleIsCode = !intent && codeDetail;
  const expandable = detail !== undefined || (failed && action.error !== "");
  const row = (
    <>
      <Icon className={cn("size-3.5 shrink-0", failed ? "text-destructive" : "text-muted-foreground")} />
      <span className={cn("min-w-0 flex-1 truncate", titleIsCode && "font-mono text-xs")}>{title}</span>
      {failed && (
        <span className="shrink-0 rounded bg-destructive/10 px-1.5 py-0.5 text-[11px] font-medium text-destructive dark:bg-destructive/20">
          Failed
        </span>
      )}
    </>
  );
  const rowClass = "flex min-h-9 items-center gap-2 rounded-md px-1.5 text-[13px] leading-snug md:min-h-8";
  if (!expandable) {
    return (
      <li data-testid="log-action" className={rowClass} title={`${kind.label} (${name})`}>
        {row}
      </li>
    );
  }
  return (
    <li data-testid="log-action">
      <details className="group/action">
        <summary
          title={`${kind.label} (${name})`}
          className={cn(
            rowClass,
            "cursor-pointer list-none outline-none select-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden",
          )}
        >
          {row}
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open/action:rotate-90" />
        </summary>
        <div className="mt-1 mb-2 ml-7 flex flex-col gap-1.5">
          <span className="text-[11px] text-muted-foreground">
            {kind.label} · <span className="font-mono">{name}</span>
          </span>
          {detail !== undefined && (
            <pre
              className={cn(
                "scrollbar-subtle max-h-60 overflow-auto overscroll-contain rounded-md bg-muted px-2.5 py-1.5 text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere",
                codeDetail ? "font-mono" : "font-sans",
              )}
            >
              {detail}
            </pre>
          )}
          <AttachmentStrip text={detail} />
          {failed && action.error !== "" && (
            <pre className="scrollbar-subtle max-h-60 overflow-auto overscroll-contain rounded-md bg-destructive/10 px-2.5 py-1.5 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere text-destructive dark:bg-destructive/20">
              {action.error}
            </pre>
          )}
          <AttachmentStrip text={action.error} />
        </div>
      </details>
    </li>
  );
}

/** "Delegated to …" / "Finished: …" marker; each chip jumps to the agent's card. */
function SubagentChanges({ runId, changes }: { runId: string; changes: SubagentChange[] }) {
  const spawned = changes[0].change === "spawned";
  return (
    <li className="flex min-h-9 flex-wrap items-center gap-1.5 px-1.5 py-1 text-xs text-muted-foreground md:min-h-8">
      <Network className="size-3.5 shrink-0" />
      <span className="font-medium">{spawned ? "Delegated to" : "Finished"}</span>
      {changes.map(({ agent }) => (
        <button
          key={agent.id}
          type="button"
          title={spawned ? (agent.description ?? agent.task) : SUBAGENT_STATUS_LABELS[agent.status]}
          onClick={() => {
            const card = document.getElementById(subagentAnchor(runId, agent.id));
            card?.scrollIntoView({ block: "nearest", behavior: "smooth" });
            card?.querySelector("details")?.setAttribute("open", "");
          }}
          className="inline-flex min-h-7 items-center gap-1 rounded-full border bg-background px-2 font-mono text-[11px] text-foreground/80 outline-none pressable hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-9 max-md:px-2.5"
        >
          {spawned ? (
            <span className="size-1.5 rounded-full bg-primary" />
          ) : (
            <SubagentStatusIcon status={agent.status} className="size-3" />
          )}
          {agent.id}
        </button>
      ))}
    </li>
  );
}

/** "read ×5 · bash ×3" for a set of actions. */
function actionBreakdown(actions: StepAction[]): string {
  const byTool = new Map<string, number>();
  for (const action of actions) {
    if (action.type === "tool") byTool.set(action.call.name, (byTool.get(action.call.name) ?? 0) + 1);
  }
  const sorted = [...byTool].sort((a, b) => b[1] - a[1]);
  return (
    sorted
      .slice(0, 3)
      .map(([name, count]) => (count > 1 ? `${name} ×${count}` : name))
      .join(" · ") + (sorted.length > 3 ? " …" : "")
  );
}

/**
 * The actions of a step; a long list shows its first few (the latest few while it is the live
 * tail) behind a "N more" toggle.
 */
function StepActions({ runId, actions, live }: { runId: string; actions: StepAction[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  const folded = !open && actions.length > ACTIONS_INLINE;
  const shown = !folded ? actions : live ? actions.slice(-ACTIONS_PEEK) : actions.slice(0, ACTIONS_PEEK);
  const hidden = folded ? actions.filter((action) => !shown.includes(action)) : [];
  const hiddenFailures = hidden.filter((action) => action.type === "tool" && action.error !== undefined).length;
  const toggle = actions.length > ACTIONS_INLINE && (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-9 w-full items-center gap-2 rounded-md px-1.5 text-left text-xs text-muted-foreground outline-none hover:bg-muted/60 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 md:min-h-8"
      >
        <ListTree className="size-3.5 shrink-0" />
        <span className="shrink-0 font-medium">
          {open ? "Show fewer" : `${live ? "" : "+"}${hidden.length} ${live ? "earlier" : "more"}`}
        </span>
        {!open && <span className="min-w-0 truncate font-mono text-[11px]">{actionBreakdown(hidden)}</span>}
        {!open && hiddenFailures > 0 && (
          <span className="shrink-0 text-destructive tabular-nums">{hiddenFailures} failed</span>
        )}
      </button>
    </li>
  );
  return (
    <ul className="flex flex-col" data-testid="step-actions">
      {folded && live && toggle}
      {shown.map((action) =>
        action.type === "tool" ? (
          <ToolActionRow key={action.key} action={action} />
        ) : (
          <SubagentChanges key={action.key} runId={runId} changes={action.changes} />
        ),
      )}
      {!(folded && live) && toggle}
    </ul>
  );
}

/** Marker on the timeline rail. */
function RailDot({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "absolute top-[3px] -left-[21.5px] size-2.5 rounded-full bg-muted-foreground/40 ring-4 ring-background",
        className,
      )}
    />
  );
}

/** One timeline entry: a step (what the agent thought or said, then did), a status line or an error. */
export function TimelineEntry({
  item,
  runId,
  start,
  live,
  final,
}: {
  item: TimelineItem;
  runId: string;
  start: string;
  /** The live tail of a running run. */
  live: boolean;
  /** The run's closing message. */
  final: boolean;
}) {
  if (item.type === "status") {
    return (
      <li className="relative">
        <RailDot className="top-[4px] -left-[20.5px] size-2 bg-border" />
        <div className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info className="mt-px size-3.5 shrink-0" />
          <ClampText text={item.event.text} lines={2} className="flex-1" />
          <Offset at={item.event.createdAt} start={start} />
        </div>
      </li>
    );
  }
  if (item.type === "error") {
    return (
      <li className="relative">
        <RailDot className="bg-destructive" />
        <div className="flex items-start gap-2 rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive dark:bg-destructive/20">
          <TriangleAlert className="mt-px size-3.5 shrink-0" />
          <ClampText text={item.event.text} className="flex-1 font-mono" />
        </div>
      </li>
    );
  }
  const { lead, actions } = item;
  const at = lead?.createdAt ?? (actions[0]?.type === "tool" ? actions[0].event.createdAt : undefined);
  const heading =
    lead?.kind === "text"
      ? { icon: MessageSquareText, label: final ? "Summary" : "Message" }
      : lead
        ? { icon: Brain, label: "Thinking" }
        : { icon: Wrench, label: "Actions" };
  const HeadingIcon = heading.icon;
  return (
    <li className="relative" data-testid="log-step">
      <RailDot className={cn(lead?.kind === "text" && "bg-primary")} />
      {/* Off-screen steps skip rendering in long logs; the side padding keeps rows' hover fills and
          focus rings inside the containment box (the rail dot stays outside it). */}
      <div className="content-auto -mx-2 px-2">
        <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
          <HeadingIcon className="size-3.5" />
          {heading.label}
          {at && (
            <>
              <span aria-hidden className="text-muted-foreground/50">
                ·
              </span>
              <Offset at={at} start={start} />
            </>
          )}
        </div>
        {lead?.kind === "text" ? (
          <div
            className={cn(
              "rounded-lg border px-3 py-2 [overflow-wrap:anywhere]",
              final ? "border-primary/30 bg-primary/5" : "bg-muted/30",
            )}
          >
            <RichText text={lead.text} className="text-sm leading-relaxed" />
          </div>
        ) : (
          lead && <ClampText text={lead.text} className="text-sm leading-relaxed text-foreground/85" />
        )}
        {actions.length > 0 && (
          <div className={cn(lead && "mt-1.5", "-mx-1.5")}>
            <StepActions runId={runId} actions={actions} live={live} />
          </div>
        )}
      </div>
    </li>
  );
}

/** At-a-glance shape of the run: how much it did and through what. */
export function RunOverview({ events, agents }: { events: RunEvent[]; agents: number }) {
  let tools = 0;
  let messages = 0;
  let errors = 0;
  const byTool = new Map<string, number>();
  for (const event of events) {
    if (event.kind === "tool") {
      tools++;
      const { name } = parseToolCall(event.text);
      byTool.set(name, (byTool.get(name) ?? 0) + 1);
    } else if (event.kind === "text") messages++;
    else if (event.kind === "error") errors++;
  }
  const breakdown = [...byTool]
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => `${name} ×${count}`)
    .join(", ");
  const items = [
    tools > 0 && { icon: Wrench, label: `${tools} tool call${tools === 1 ? "" : "s"}`, title: breakdown },
    agents > 0 && { icon: Network, label: `${agents} agent${agents === 1 ? "" : "s"}` },
    messages > 0 && { icon: MessageSquareText, label: `${messages} message${messages === 1 ? "" : "s"}` },
    errors > 0 && { icon: TriangleAlert, label: `${errors} error${errors === 1 ? "" : "s"}`, danger: true },
  ].filter((item) => item !== false);
  if (items.length === 0) return null;
  return (
    <ul aria-label="Run overview" className="flex flex-wrap gap-1.5">
      {items.map(({ icon: Icon, label, title, danger }) => (
        <li
          key={label}
          title={title}
          className={cn(
            "inline-flex h-6 items-center gap-1 rounded-md bg-muted px-2 font-mono text-[11px] text-muted-foreground tabular-nums",
            danger && "bg-destructive/10 text-destructive dark:bg-destructive/20",
          )}
        >
          <Icon className="size-3" />
          {label}
        </li>
      ))}
    </ul>
  );
}

export interface LiveOutput {
  kind: "text" | "thinking";
  /** Accumulated text of the message being written. */
  text: string;
}

const Caret = () => (
  <span
    aria-hidden
    className="ml-0.5 inline-block h-[1.1em] w-1.5 translate-y-[0.2em] rounded-[1px] bg-foreground/50 motion-safe:animate-pulse"
  />
);

/** Pulsing status dot: a solid dot with a breathing halo (transform/opacity only). */
export function LiveDot({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("relative inline-flex size-2 shrink-0", className)}>
      <span className="absolute inset-0 rounded-full bg-primary animate-breathe" />
      <span className="relative inline-flex size-full rounded-full bg-primary" />
    </span>
  );
}

export function WorkingIndicator() {
  return (
    <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
      <LiveDot />
      Working…
    </div>
  );
}

/** Placeholder shaped like the steps timeline while a run's events load. */
export function LogSkeleton() {
  return (
    <div aria-busy className="mt-1 ml-[5px] flex flex-col gap-5 border-l pl-4">
      <span className="sr-only">Loading log…</span>
      {[0.66, 0.9, 0.5].map((width, i) => (
        <div key={i} className="flex flex-col gap-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-4" style={{ width: `${width * 100}%` }} />
          <Skeleton className="h-8 w-full" />
        </div>
      ))}
    </div>
  );
}

/** The agent's in-progress message, updated from `run.delta` until the persisted event lands. */
export function LiveBlock({ live }: { live: LiveOutput }) {
  if (live.kind === "thinking") {
    return (
      <div data-testid="live-output" aria-live="polite" className="text-xs text-muted-foreground italic">
        <span className="inline-flex items-center gap-1.5 not-italic">
          <Brain className="size-3.5" />
          Thinking
        </span>
        <p className="mt-1 ml-1.5 line-clamp-2 border-l-2 pl-3 break-words">
          {live.text.slice(-400)}
          <Caret />
        </p>
      </div>
    );
  }
  // Streamed text renders as markdown so it doesn't reflow when the persisted message replaces it.
  return (
    <div data-testid="live-output" aria-live="polite" className="text-sm leading-relaxed">
      <RichText text={live.text} />
      <Caret />
    </div>
  );
}
