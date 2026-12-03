"use client";

import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArrowDown, ChevronRight, ListTree, MessageSquare, ScrollText, TextWrap } from "lucide-react";
import { toast } from "sonner";
import { AttachmentViewer } from "@/components/attachment-viewer";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api-client";
import { buildActivityFeed } from "@/lib/activity-feed";
import { parseSubagent } from "@/lib/subagents";
import type { Comment, Run, RunEvent, SteerState, SubagentSnapshot, Task } from "@/lib/types";
import type { BoardStreamListener } from "@/hooks/use-board";
import {
  LiveBlock,
  type LiveOutput,
  LiveDot,
  LogSkeleton,
  MONO_WRAP,
  RawEventLine,
  RunOverview,
  RunStatusBadge,
  TimelineEntry,
  WorkingIndicator,
} from "@/components/board/agent-log";
import { CommentItem, useFeedbackComposer } from "@/components/board/comment-thread";
import { errorMessage, formatDateTime, formatDuration, formatRelative, useNow } from "@/components/board/format";
import { RunAgents } from "@/components/board/run-agents";

const PAGE_SIZE = 500;
/** Distance from the end (px) still treated as "following" the stream. */
const STICK_THRESHOLD = 48;
/** localStorage keys of the view preferences. */
const WRAP_KEY = "omp-ui:agent-log-wrap";
const VIEW_KEY = "omp-ui:agent-log-view";

const NO_EVENTS: RunEvent[] = [];
const NO_AGENTS: SubagentSnapshot[] = [];

type LogView = "steps" | "raw";

/** Merge events by `seq`, keeping ascending order and dropping duplicates. */
function mergeEvents(prev: RunEvent[], incoming: RunEvent[]): RunEvent[] {
  if (incoming.length === 0) return prev;
  const lastSeq = prev.length ? prev[prev.length - 1].seq : Number.NEGATIVE_INFINITY;
  const ascending = incoming.every((event, i) => i === 0 || incoming[i - 1].seq < event.seq);
  if (ascending && incoming[0].seq > lastSeq) return prev.concat(incoming);
  const bySeq = new Map(prev.map((event) => [event.seq, event]));
  for (const event of incoming) bySeq.set(event.seq, event);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

/** `map` without `keys`; the same map when none of them is in it. */
function withoutKeys<V>(map: ReadonlyMap<string, V>, keys: readonly string[]): ReadonlyMap<string, V> {
  if (!keys.some((key) => map.has(key))) return map;
  const next = new Map(map);
  for (const key of keys) next.delete(key);
  return next;
}

function readPreference(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePreference(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not persisted (private mode); the choice still applies.
  }
}

/** Start of a run in the stream: status, timing and (when open) its prompt, overview and subagents. */
function RunHeader({
  run,
  expanded,
  events,
  liveAgents,
  loaded,
  now,
  onToggle,
}: {
  run: Run;
  expanded: boolean;
  events: RunEvent[];
  /** Subagent progress published between their persisted `agent` events. */
  liveAgents: ReadonlyMap<string, SubagentSnapshot> | undefined;
  loaded: boolean;
  now: number;
  onToggle: () => void;
}) {
  const running = run.status === "running";
  const agents = useMemo(() => {
    if (!expanded) return NO_AGENTS;
    const latest = new Map<string, SubagentSnapshot>();
    for (const event of events) {
      if (event.kind !== "agent") continue;
      const agent = parseSubagent(event.text);
      if (agent) latest.set(agent.id, agent);
    }
    if (liveAgents) for (const [id, agent] of liveAgents) if (latest.has(id)) latest.set(id, agent);
    return [...latest.values()];
  }, [expanded, events, liveAgents]);
  const end = run.endedAt ? new Date(run.endedAt).getTime() : now;

  return (
    <li className="flex min-w-0 flex-col gap-3">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="flex min-h-11 w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-xs outline-none pressable hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 md:min-h-9"
      >
        <ChevronRight
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
            expanded && "rotate-90",
          )}
        />
        <RunStatusBadge status={run.status} />
        <time
          dateTime={run.startedAt}
          title={formatDateTime(run.startedAt)}
          className="min-w-0 truncate text-muted-foreground"
        >
          Started {formatRelative(run.startedAt, now)}
        </time>
        <span className="ml-auto shrink-0 font-mono text-muted-foreground tabular-nums">
          {formatDuration(end - new Date(run.startedAt).getTime())}
        </span>
      </button>

      {expanded && (
        <>
          <RunOverview events={events} agents={agents.length} />

          {run.prompt && (
            <details className="group rounded-lg border text-xs">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 font-medium text-muted-foreground select-none md:min-h-9 [&::-webkit-details-marker]:hidden">
                <ChevronRight className="size-3.5 transition-transform motion-reduce:transition-none group-open:rotate-90" />
                Prompt
              </summary>
              <pre
                className={cn(
                  "scrollbar-subtle max-h-72 overflow-auto overscroll-contain border-t px-3 py-2 font-mono leading-relaxed",
                  MONO_WRAP,
                  "break-words",
                )}
              >
                {run.prompt}
              </pre>
            </details>
          )}

          {agents.length > 0 && <RunAgents runId={run.id} agents={agents} />}

          {!loaded && events.length === 0 ? (
            <LogSkeleton />
          ) : loaded && events.length === 0 && !running ? (
            <p className="text-sm text-muted-foreground">No output recorded for this run.</p>
          ) : null}
        </>
      )}
    </li>
  );
}

/**
 * The card's whole activity as one chronological stream, like the OMP CLI transcript: your
 * messages, each run (what the agent thought, said and did, its subagents, status lines, errors)
 * and the agent's result comments, with the composer pinned below. It follows the live tail
 * until you scroll up.
 */
export function TaskActivity({
  task,
  comments,
  runs,
  cards,
  steerStates,
  subscribe,
  scrollRef,
  visible,
  boardId,
  onOpenCard,
  onSend,
  onSetResolved,
  onStop,
  stopping,
}: {
  task: Task;
  /** Oldest first. */
  comments: Comment[];
  runs: Run[];
  /** Cards of the board, to name the sender of agent-to-agent messages. */
  cards: Task[];
  /** Live delivery state of comments steered into the running agent, by comment id. */
  steerStates?: ReadonlyMap<string, SteerState>;
  subscribe: (listener: BoardStreamListener) => () => void;
  /** The scroll container the stream lives in (used for follow-the-tail scrolling). */
  scrollRef: RefObject<HTMLDivElement | null>;
  /** Whether the activity tab is currently shown. */
  visible: boolean;
  boardId?: string;
  onOpenCard: (taskId: string) => void;
  /** Resolves true when the comment was posted. */
  onSend: (body: string) => Promise<boolean>;
  onSetResolved: (comment: Comment, resolved: boolean) => Promise<void>;
  onStop?: () => void;
  stopping?: boolean;
}) {
  const sortedRuns = useMemo(
    () => runs.slice().sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt)),
    [runs],
  );
  const newestRun = sortedRuns.at(-1);
  const newestId = newestRun?.id;
  const running = newestRun?.status === "running";
  const now = useNow(sortedRuns.some((run) => run.status === "running") ? 1000 : 30_000);

  // "steps": readable timeline (default); "raw": every event as recorded.
  const [view, setViewState] = useState<LogView>("steps");
  // Raw view: wrap long monospace lines (default) or keep them and scroll the stream sideways.
  const [wrap, setWrapState] = useState(true);
  useEffect(() => {
    setViewState(readPreference(VIEW_KEY) === "raw" ? "raw" : "steps");
    setWrapState(readPreference(WRAP_KEY) !== "false");
  }, []);
  const setView = (next: LogView) => {
    setViewState(next);
    writePreference(VIEW_KEY, next);
  };
  const setWrap = (next: boolean) => {
    setWrapState(next);
    writePreference(WRAP_KEY, String(next));
  };

  // The newest and any running run are open; older ones fold until opened. The user's toggles win.
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const expandedIds = useMemo(() => {
    const open = new Set<string>();
    for (const run of sortedRuns) {
      if (toggled.get(run.id) ?? (run.id === newestId || run.status === "running")) open.add(run.id);
    }
    return open;
  }, [sortedRuns, toggled, newestId]);
  const expandedRef = useRef(expandedIds);
  expandedRef.current = expandedIds;

  const [eventsByRun, setEventsByRun] = useState<ReadonlyMap<string, RunEvent[]>>(() => new Map());
  const eventsRef = useRef(eventsByRun);
  eventsRef.current = eventsByRun;
  // Runs whose events were paged in completely at least once; `loadingRef` guards the ones in flight.
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(() => new Set());
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;
  const loadingRef = useRef(new Set<string>());
  // Streaming preview of the message each running agent is writing right now.
  const [live, setLive] = useState<ReadonlyMap<string, LiveOutput>>(() => new Map());
  // Subagent progress published between their persisted `agent` events, by run.
  const [liveAgents, setLiveAgents] = useState<ReadonlyMap<string, ReadonlyMap<string, SubagentSnapshot>>>(
    () => new Map(),
  );
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // A run that stopped has no live message or subagent progress left.
  useEffect(() => {
    const stopped = sortedRuns.filter((run) => run.status !== "running").map((run) => run.id);
    setLive((prev) => withoutKeys(prev, stopped));
    setLiveAgents((prev) => withoutKeys(prev, stopped));
  }, [sortedRuns]);

  /** Page a run's events in from `from` (an `after` cursor). */
  const fetchRun = useCallback(async (runId: string, from: number) => {
    let after = from;
    for (;;) {
      const page = await api.runs.events(runId, after, PAGE_SIZE);
      if (!aliveRef.current) return;
      if (page.length > 0) {
        setEventsByRun((prev) => new Map(prev).set(runId, mergeEvents(prev.get(runId) ?? NO_EVENTS, page)));
        after = page[page.length - 1].seq;
      }
      if (page.length < PAGE_SIZE) return;
    }
  }, []);

  // Open runs load their events once; folded runs wait until opened.
  useEffect(() => {
    for (const runId of expandedIds) {
      if (loadedRef.current.has(runId) || loadingRef.current.has(runId)) continue;
      loadingRef.current.add(runId);
      fetchRun(runId, 0)
        .then(() => {
          if (aliveRef.current) setLoaded((prev) => new Set(prev).add(runId));
        })
        .catch((err) => {
          if (aliveRef.current) toast.error("Couldn't load agent log", { description: errorMessage(err) });
        })
        .finally(() => loadingRef.current.delete(runId));
    }
  }, [expandedIds, fetchRun]);

  useEffect(
    () =>
      subscribe((event) => {
        if (event.type === "stream.reconnected") {
          // Only what was missed: everything after each loaded run's last event.
          for (const runId of loadedRef.current) {
            const events = eventsRef.current.get(runId);
            fetchRun(runId, events?.length ? events[events.length - 1].seq : 0).catch((err) => {
              if (aliveRef.current) toast.error("Couldn't load agent log", { description: errorMessage(err) });
            });
          }
        } else if (event.type === "run.event") {
          const persisted = event.event;
          const { runId } = persisted;
          if (expandedRef.current.has(runId) || loadedRef.current.has(runId)) {
            setEventsByRun((prev) => new Map(prev).set(runId, mergeEvents(prev.get(runId) ?? NO_EVENTS, [persisted])));
          }
          if (persisted.kind === "agent") {
            // A persisted snapshot is newer than any live one before it.
            const id = parseSubagent(persisted.text)?.id;
            if (!id) return;
            setLiveAgents((prev) => {
              const agents = prev.get(runId);
              if (!agents?.has(id)) return prev;
              const rest = withoutKeys(agents, [id]);
              return rest.size > 0 ? new Map(prev).set(runId, rest) : withoutKeys(prev, [runId]);
            });
          } else {
            // The finished message replaces its streaming preview.
            setLive((prev) => (prev.get(runId)?.kind === persisted.kind ? withoutKeys(prev, [runId]) : prev));
          }
        } else if (event.type === "run.delta") {
          setLive((prev) => new Map(prev).set(event.runId, { kind: event.kind, text: event.text }));
        } else if (event.type === "run.agent") {
          const { runId, agent } = event;
          setLiveAgents((prev) => new Map(prev).set(runId, new Map(prev.get(runId)).set(agent.id, agent)));
        }
      }),
    [subscribe, fetchRun],
  );

  const feed = useMemo(
    () => buildActivityFeed({ runs: sortedRuns, comments, eventsByRun, expanded: expandedIds }),
    [sortedRuns, comments, eventsByRun, expandedIds],
  );
  const runById = useMemo(() => new Map(sortedRuns.map((run) => [run.id, run])), [sortedRuns]);
  const liveOutput = newestId ? live.get(newestId) : undefined;

  // Follow the tail while the agent is live, unless the user scrolled up.
  const endRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  // Set by sending or "Jump to latest": keep following the end even once the run is over, until the user scrolls up.
  const pinnedRef = useRef(false);
  const [following, setFollowing] = useState(true);
  const [scrollRequest, setScrollRequest] = useState(0);

  const follow = useCallback(() => {
    followRef.current = true;
    pinnedRef.current = true;
    setFollowing(true);
    setScrollRequest((count) => count + 1);
  }, []);

  const composer = useFeedbackComposer({
    task,
    onSend,
    boardId,
    onStop,
    stopping,
    floating:
      running && !following ? (
        <Button
          size="sm"
          variant="secondary"
          className="rounded-full shadow-diffuse pressable max-md:h-11 max-md:px-4"
          onClick={follow}
        >
          <ArrowDown />
          Jump to latest
        </Button>
      ) : undefined,
    onSent: follow,
  });

  // The composer is sticky over the bottom of the scroll container: the tail is the part above it.
  const distanceFromEnd = useCallback(() => {
    const container = scrollRef.current;
    const end = endRef.current;
    if (!container || !end) return 0;
    const bottom = Math.min(
      container.getBoundingClientRect().bottom,
      composer.formRef.current?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY,
    );
    return end.getBoundingClientRect().bottom - bottom;
  }, [scrollRef, composer.formRef]);

  const scrollToEnd = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return;
    const distance = distanceFromEnd();
    if (distance > 0) container.scrollTop += distance + 16;
  }, [scrollRef, distanceFromEnd]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container || !visible) return;
    const onScroll = () => {
      const near = distanceFromEnd() < STICK_THRESHOLD;
      followRef.current = near;
      if (!near) pinnedRef.current = false;
      setFollowing(near);
    };
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => container.removeEventListener("scroll", onScroll);
  }, [scrollRef, visible, distanceFromEnd]);

  // Showing the tab, or a new run starting, follows the tail again.
  useLayoutEffect(() => {
    if (!visible) return;
    followRef.current = true;
    setFollowing(true);
  }, [visible, newestId]);

  useLayoutEffect(() => {
    if (visible && followRef.current && (running || pinnedRef.current)) scrollToEnd();
  }, [feed, liveOutput, visible, running, scrollRequest, scrollToEnd]);

  const lastEntry = feed.at(-1);
  // The live block joins the rail of the newest run's events when they end the stream.
  const tailInEvents = running && lastEntry?.type === "events" && lastEntry.runId === newestId;
  const liveNode = liveOutput ? <LiveBlock live={liveOutput} /> : <WorkingIndicator />;

  return (
    <div data-wrap={view === "raw" ? wrap : true} className="group/log flex min-h-full min-w-0 flex-col">
      {sortedRuns.length > 0 && (
        <div className="sticky top-0 z-[5] flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b bg-background/90 px-4 py-1.5 text-xs text-muted-foreground backdrop-blur supports-backdrop-filter:bg-background/75 md:px-5">
          {running && (
            <span
              title={following ? "Scrolls with new output" : "Scroll to the end to follow again"}
              className={cn(
                "inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-[11px] font-medium",
                following ? "bg-primary/10 text-primary dark:bg-primary/15" : "bg-muted text-muted-foreground",
              )}
            >
              {following ? (
                <LiveDot className="size-1.5" />
              ) : (
                <span aria-hidden className="size-1.5 rounded-full bg-muted-foreground/60" />
              )}
              {following ? "Live" : "Paused"}
            </span>
          )}
          <div className="ml-auto flex items-center gap-1">
            {view === "raw" && (
              <Button
                variant="ghost"
                size="sm"
                role="switch"
                aria-checked={wrap}
                title="Wrap long lines of tool calls, errors and the prompt"
                onClick={() => setWrap(!wrap)}
                className={cn(
                  "h-8 gap-1.5 px-2 text-xs text-muted-foreground pressable max-md:h-11 max-md:px-3",
                  wrap && "bg-accent text-foreground",
                )}
              >
                <TextWrap />
                Wrap
              </Button>
            )}
            <div role="radiogroup" aria-label="Log view" className="inline-flex rounded-lg bg-muted p-0.5">
              {(
                [
                  { value: "steps", label: "Steps", icon: ListTree, title: "What the agent did, step by step" },
                  { value: "raw", label: "Raw", icon: ScrollText, title: "Every event as recorded" },
                ] as const
              ).map(({ value, label, icon: Icon, title }) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={view === value}
                  title={title}
                  onClick={() => setView(value)}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium outline-none pressable focus-visible:ring-3 focus-visible:ring-ring/50 max-md:h-10 max-md:px-3",
                    view === value
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5" />
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {feed.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-12 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <MessageSquare className="size-5" />
          </span>
          <p className="text-sm font-medium">No activity yet</p>
          <p className="max-w-xs text-sm text-muted-foreground">
            Press Start, or leave feedback below — the agent&apos;s replies and everything it does show up here.
          </p>
        </div>
      ) : (
        <ol className="flex flex-1 flex-col gap-5 px-4 py-5 md:px-5">
          {feed.map((entry, index) => {
            if (entry.type === "comment") {
              return (
                <CommentItem
                  key={entry.comment.id}
                  comment={entry.comment}
                  now={now}
                  cards={cards}
                  runs={sortedRuns}
                  steer={steerStates?.get(entry.comment.id)}
                  onOpenCard={onOpenCard}
                  onSetResolved={onSetResolved}
                  onAttachmentFeedback={composer.quote}
                />
              );
            }
            if (entry.type === "run") {
              const { run } = entry;
              return (
                <RunHeader
                  key={`run-${run.id}`}
                  run={run}
                  expanded={entry.expanded}
                  events={eventsByRun.get(run.id) ?? NO_EVENTS}
                  liveAgents={liveAgents.get(run.id)}
                  loaded={loaded.has(run.id)}
                  now={now}
                  onToggle={() => setToggled((prev) => new Map(prev).set(run.id, !entry.expanded))}
                />
              );
            }
            const run = runById.get(entry.runId);
            if (!run) return null;
            const tail = tailInEvents && index === feed.length - 1;
            const key = `events-${entry.runId}-${entry.events[0].seq}`;
            if (view === "raw") {
              return (
                <li key={key} className="min-w-0">
                  <div
                    data-vaul-no-drag
                    className="flex min-w-0 flex-col gap-2.5 group-data-[wrap=false]/log:scroll-row group-data-[wrap=false]/log:pb-2"
                  >
                    {entry.events.map((event) => (
                      <div
                        key={event.seq}
                        // Wrapped lines only: containment would clip unwrapped lines that scroll sideways.
                        className="group-data-[wrap=true]/log:content-auto group-data-[wrap=true]/log:[contain-intrinsic-size:auto_24px]"
                      >
                        <RawEventLine event={event} />
                      </div>
                    ))}
                    {tail && liveNode}
                  </div>
                </li>
              );
            }
            return (
              <li key={key} className="min-w-0">
                <ol data-testid="log-steps" className="ml-[5px] flex min-w-0 flex-col gap-4 border-l pl-4">
                  {entry.items.map((item, i) => (
                    <TimelineEntry
                      key={item.key}
                      item={item}
                      runId={entry.runId}
                      start={run.startedAt}
                      live={tail && !liveOutput && i === entry.items.length - 1}
                      final={item.key === entry.finalKey}
                    />
                  ))}
                  {tail && (
                    <li className="relative">
                      <LiveDot className="absolute top-[3px] -left-[21.5px] size-2.5" />
                      {liveNode}
                    </li>
                  )}
                </ol>
              </li>
            );
          })}
          {running && !tailInEvents && (
            <li className="min-w-0">
              {view === "raw" ? (
                liveNode
              ) : (
                <ol className="ml-[5px] flex min-w-0 flex-col border-l pl-4">
                  <li className="relative">
                    <LiveDot className="absolute top-[3px] -left-[21.5px] size-2.5" />
                    {liveNode}
                  </li>
                </ol>
              )}
            </li>
          )}
        </ol>
      )}
      <div ref={endRef} />
      <AttachmentViewer />

      {composer.form}
    </div>
  );
}
