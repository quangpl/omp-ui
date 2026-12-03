"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { formatRelative, useNow } from "@/components/board/format";
import { Button } from "@/components/ui/button";
import { AgentHub } from "@/components/activity/agent-hub";
import type { HubCard } from "@/components/activity/agent-hub-model";
import { useLiveAgents } from "@/components/activity/use-live-agents";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { api, subscribeEvents } from "@/lib/api-client";
import type { Dashboard, ServerEvent } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Events that change anything the dashboard aggregates; chatty run output is ignored. */
const REFRESH_EVENTS: Partial<Record<ServerEvent["type"], true>> = {
  "task.updated": true,
  "task.deleted": true,
  "board.updated": true,
  "board.deleted": true,
  "queue.updated": true,
  "run.updated": true,
};
const REFRESH_DEBOUNCE_MS = 250;
const CLOCK_TICK_MS = 30_000;

export default function ActivityPage() {
  useDocumentTitle("Activity");
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const now = useNow(CLOCK_TICK_MS);
  const { live, onEvent } = useLiveAgents(dashboard?.queue.running.map((entry) => entry.taskId) ?? []);
  const hubCards = useMemo(
    () =>
      new Map<string, HubCard>(
        (dashboard?.queue.running ?? []).map((entry) => [
          entry.taskId,
          { boardId: entry.boardId, boardName: entry.boardName, title: entry.title },
        ]),
      ),
    [dashboard],
  );

  const load = useCallback(async () => {
    try {
      setDashboard(await api.dashboard());
      setUpdatedAt(Date.now());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error && err.message ? err.message : "Couldn't load the running cards.");
    }
  }, []);

  useEffect(() => {
    void load();
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(), REFRESH_DEBOUNCE_MS);
    };
    const unsubscribe = subscribeEvents(
      (event) => {
        onEvent(event);
        if (REFRESH_EVENTS[event.type]) refresh();
      },
      { onReconnect: refresh },
    );
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [load, onEvent]);

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader
        title="Activity"
        subtitle="What your agents are doing and reported, live across every project"
        actions={
          <div className="flex items-center gap-2">
            {updatedAt !== null && (
              <span className="hidden font-mono text-xs text-muted-foreground sm:inline">
                Updated {formatRelative(new Date(updatedAt).toISOString(), now)}
              </span>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="pressable-icon size-11 md:size-9"
              aria-label="Refresh"
              title="Refresh"
              disabled={refreshing || dashboard === null}
              onClick={() => void refresh()}
            >
              <RefreshCwIcon className={cn(refreshing && "animate-spin motion-reduce:animate-none")} />
            </Button>
          </div>
        }
      />
      <main className="px-safe pb-safe flex-1">
        <div className="animate-page-in mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 md:py-10 lg:px-8">
          {loadError && (
            <p
              role="alert"
              className="mb-4 flex items-center gap-2 rounded-[3px] border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
              <TriangleAlertIcon className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 truncate">Couldn't refresh: {loadError}</span>
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Retry
              </Button>
            </p>
          )}
          <AgentHub refreshKey={dashboard?.generatedAt ?? 0} live={live} cards={hubCards} now={now} />
        </div>
      </main>
    </div>
  );
}
