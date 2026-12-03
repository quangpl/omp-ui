import { describe, expect, it } from "vitest";
import { buildActivityFeed, type FeedEntry } from "@/lib/activity-feed";
import type { Comment, Run, RunEvent, RunEventKind } from "@/lib/types";

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();

let seq = 0;
function ev(runId: string, second: number, kind: RunEventKind, text: string): RunEvent {
  seq++;
  return { seq, runId, taskId: "t", kind, text, createdAt: at(second) };
}

function run(id: string, startSecond: number, overrides: Partial<Run> = {}): Run {
  return {
    id,
    taskId: "t",
    status: "succeeded",
    prompt: "go",
    summary: null,
    error: null,
    startedAt: at(startSecond),
    endedAt: at(startSecond + 100),
    userId: null,
    nodeId: null,
    nodeName: null,
    ...overrides,
  };
}

function comment(id: string, second: number, author: Comment["author"], body: string): Comment {
  return {
    id,
    taskId: "t",
    author,
    body,
    resolved: false,
    resolvedAt: null,
    resolvedByRunId: null,
    fromTaskId: null,
    userId: null,
    createdAt: at(second),
  };
}

/** One token per entry: `run:<id>`, `events:<run>[<keys>]`, `comment:<id>`. */
function shape(feed: FeedEntry[]): string[] {
  return feed.map((entry) => {
    if (entry.type === "run") return `run:${entry.run.id}`;
    if (entry.type === "comment") return `comment:${entry.comment.id}`;
    return `events:${entry.runId}[${entry.items.map((item) => item.key).join(",")}]`;
  });
}

const all = (...runIds: string[]) => new Set(runIds);

describe("buildActivityFeed", () => {
  it("splits a run's events around a steering comment posted while it ran", () => {
    const a = [ev("r1", 11, "text", "Starting"), ev("r1", 12, "tool", "▸ read: a.ts")];
    const b = [ev("r1", 31, "tool", "▸ bash: pnpm test"), ev("r1", 32, "text", "Working on it")];
    const steer = comment("c1", 20, "user", "Also update the docs");
    const feed = buildActivityFeed({
      runs: [run("r1", 10, { status: "running", endedAt: null })],
      comments: [steer],
      eventsByRun: new Map([["r1", [...a, ...b]]]),
      expanded: all("r1"),
    });
    expect(shape(feed)).toEqual([
      "run:r1",
      `events:r1[step-${a[0].seq}]`,
      "comment:c1",
      `events:r1[step-${b[0].seq},step-${b[1].seq}]`,
    ]);
  });

  it("shows only the header of a collapsed run", () => {
    const events = [ev("r1", 11, "text", "Hello")];
    const feed = buildActivityFeed({
      runs: [run("r1", 10), run("r2", 200)],
      comments: [comment("c1", 150, "user", "ok")],
      eventsByRun: new Map([["r1", events]]),
      expanded: all("r2"),
    });
    expect(shape(feed)).toEqual(["run:r1", "comment:c1", "run:r2"]);
    expect(feed.map((entry) => entry.type === "run" && entry.expanded)).toEqual([false, false, true]);
  });

  it("orders runs and comments by time, a header before its events and events before an equal-time comment", () => {
    const first = [ev("r1", 10, "text", "one")];
    const second = [ev("r2", 300, "text", "two")];
    const feed = buildActivityFeed({
      runs: [run("r2", 300), run("r1", 10)],
      comments: [comment("late", 400, "user", "x"), comment("tie", 10, "user", "y"), comment("mid", 100, "user", "z")],
      eventsByRun: new Map([
        ["r1", first],
        ["r2", second],
      ]),
      expanded: all("r1", "r2"),
    });
    expect(shape(feed)).toEqual([
      "run:r1",
      `events:r1[step-${first[0].seq}]`,
      "comment:tie",
      "comment:mid",
      "run:r2",
      `events:r2[step-${second[0].seq}]`,
      "comment:late",
    ]);
  });

  it("drops the closing message the agent's result comment repeats", () => {
    const events = [ev("r1", 11, "tool", "▸ read: a.ts"), ev("r1", 12, "text", "All done.\n")];
    const feed = buildActivityFeed({
      runs: [run("r1", 10, { summary: "All done." })],
      comments: [comment("c1", 13, "agent", "All done.")],
      eventsByRun: new Map([["r1", events]]),
      expanded: all("r1"),
    });
    expect(shape(feed)).toEqual(["run:r1", `events:r1[step-${events[0].seq}]`, "comment:c1"]);
  });

  it("drops the closing message of a run without a summary when the comment says Done.", () => {
    const events = [ev("r1", 11, "text", "Done.")];
    const feed = buildActivityFeed({
      runs: [run("r1", 10)],
      comments: [comment("c1", 12, "agent", "Done.")],
      eventsByRun: new Map([["r1", events]]),
      expanded: all("r1"),
    });
    expect(shape(feed)).toEqual(["run:r1", "comment:c1"]);
  });

  it("keeps the closing message, marked as the summary, when no result comment repeats it", () => {
    const events = [ev("r1", 11, "text", "All done.")];
    const stale = comment("old", 5, "agent", "All done.");
    const unrelated = comment("c1", 13, "agent", "Something else");
    const byUser = comment("c2", 14, "user", "All done.");
    const feed = buildActivityFeed({
      runs: [run("r1", 10, { summary: "All done." })],
      comments: [stale, unrelated, byUser],
      eventsByRun: new Map([["r1", events]]),
      expanded: all("r1"),
    });
    const entry = feed.find((item) => item.type === "events");
    expect(entry).toMatchObject({ type: "events", finalKey: `step-${events[0].seq}` });
    expect(shape(feed)).toEqual([
      "comment:old",
      "run:r1",
      `events:r1[step-${events[0].seq}]`,
      "comment:c1",
      "comment:c2",
    ]);
  });

  it("keeps a final message the agent followed with more work, and never marks a running run's", () => {
    const followed = [ev("r1", 11, "text", "All done."), ev("r1", 12, "tool", "▸ bash: ls")];
    const live = [ev("r2", 111, "text", "Almost")];
    const feed = buildActivityFeed({
      runs: [run("r1", 10, { summary: "All done." }), run("r2", 110, { status: "running", endedAt: null })],
      comments: [comment("c1", 13, "agent", "All done.")],
      eventsByRun: new Map([
        ["r1", followed],
        ["r2", live],
      ]),
      expanded: all("r1", "r2"),
    });
    const events = feed.filter((entry) => entry.type === "events");
    expect(events.map((entry) => entry.finalKey)).toEqual([null, null]);
    expect(shape(feed)[1]).toBe(`events:r1[step-${followed[0].seq}]`);
  });
});
