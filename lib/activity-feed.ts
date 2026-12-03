// The card's activity as ONE chronological stream (like the OMP CLI transcript): run headers, the
// events each run recorded, and the feedback comments (yours and the agent's), merged by time.
import { buildTimeline, type TimelineItem } from "@/lib/run-log";
import type { Comment, Run, RunEvent } from "@/lib/types";

export type FeedEntry =
  /** A run starts: its status, prompt and overview. */
  | { type: "run"; run: Run; expanded: boolean }
  /**
   * A contiguous stretch of one run's events, built into a timeline. A comment posted while the
   * run was going splits the run's events into several of these.
   */
  | {
      type: "events";
      runId: string;
      /** The segment's events as recorded, for the raw view. */
      events: RunEvent[];
      items: TimelineItem[];
      /** Key of the run's closing "Summary" step (shared by all the run's segments); null when it has none. */
      finalKey: string | null;
    }
  | { type: "comment"; comment: Comment };

export interface ActivityFeedInput {
  runs: readonly Run[];
  comments: readonly Comment[];
  /** Events of the runs loaded so far, ascending by `seq`. */
  eventsByRun: ReadonlyMap<string, RunEvent[]>;
  /** Runs shown open; the others contribute only their header. */
  expanded: ReadonlySet<string>;
}

// At equal timestamps a run header leads its own events, and events precede a comment.
type Atom =
  | { at: number; rank: 0; run: Run }
  | { at: number; rank: 1; event: RunEvent }
  | { at: number; rank: 2; comment: Comment };

/** The result comment the agent posts when a run ends: its summary, or "Done." without one. */
function closingComment(run: Run, comments: readonly Comment[]): Comment | undefined {
  const body = (run.summary || "Done.").trim();
  const startedAt = Date.parse(run.startedAt);
  return comments.find(
    (comment) =>
      comment.author === "agent" && Date.parse(comment.createdAt) >= startedAt && comment.body.trim() === body,
  );
}

/**
 * The run's closing message: its last message, unless the agent did more after it. `dropSeq` is
 * set when the agent's result comment repeats it, so the stream shows the comment only.
 */
function closingStep(
  run: Run,
  events: RunEvent[],
  comments: readonly Comment[],
): { finalKey: string | null; dropSeq: number | null } {
  if (run.status === "running") return { finalKey: null, dropSeq: null };
  const last = buildTimeline(events).findLast((item) => item.type === "step");
  if (last?.type !== "step" || last.lead?.kind !== "text" || last.actions.length > 0) {
    return { finalKey: null, dropSeq: null };
  }
  const comment = closingComment(run, comments);
  if (comment && comment.body.trim() === last.lead.text.trim()) {
    return { finalKey: null, dropSeq: last.lead.seq };
  }
  return { finalKey: last.key, dropSeq: null };
}

export function buildActivityFeed({ runs, comments, eventsByRun, expanded }: ActivityFeedInput): FeedEntry[] {
  const atoms: Atom[] = [];
  const finalKeys = new Map<string, string | null>();
  const sortedRuns = runs.slice().sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  for (const run of sortedRuns) {
    const startedAt = Date.parse(run.startedAt);
    atoms.push({ at: startedAt, rank: 0, run });
    const events = expanded.has(run.id) ? eventsByRun.get(run.id) : undefined;
    if (!events?.length) continue;
    const { finalKey, dropSeq } = closingStep(run, events, comments);
    finalKeys.set(run.id, finalKey);
    for (const event of events) {
      if (event.seq === dropSeq) continue;
      // Never before its own run header.
      atoms.push({ at: Math.max(Date.parse(event.createdAt), startedAt), rank: 1, event });
    }
  }
  for (const comment of comments) atoms.push({ at: Date.parse(comment.createdAt), rank: 2, comment });
  // Stable, and the atoms are mostly in order already, so this is close to linear.
  atoms.sort((a, b) => a.at - b.at || a.rank - b.rank);

  const feed: FeedEntry[] = [];
  let segment: RunEvent[] = [];
  const flush = () => {
    if (segment.length === 0) return;
    const runId = segment[0].runId;
    const items = buildTimeline(segment);
    if (items.length > 0) {
      feed.push({ type: "events", runId, events: segment, items, finalKey: finalKeys.get(runId) ?? null });
    }
    segment = [];
  };
  for (const atom of atoms) {
    if (atom.rank === 1) {
      if (segment.length > 0 && segment[0].runId !== atom.event.runId) flush();
      segment.push(atom.event);
      continue;
    }
    flush();
    if (atom.rank === 0) feed.push({ type: "run", run: atom.run, expanded: expanded.has(atom.run.id) });
    else feed.push({ type: "comment", comment: atom.comment });
  }
  flush();
  return feed;
}
