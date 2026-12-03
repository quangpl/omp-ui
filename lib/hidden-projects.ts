"use client";

import { useSyncExternalStore } from "react";

// Projects the user hid from the sidebar's "Your projects" list. A per-browser preference kept in
// localStorage; hidden projects stay on the dashboard and in "All projects".

const KEY = "omp-ui:hidden-projects";
const EMPTY: ReadonlySet<string> = new Set();

let cache: ReadonlySet<string> | null = null;
const listeners = new Set<() => void>();

function read(): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(stored) ? new Set(stored.filter((id): id is string => typeof id === "string")) : EMPTY;
  } catch {
    return EMPTY;
  }
}

function snapshot(): ReadonlySet<string> {
  cache ??= read();
  return cache;
}

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab changed it.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== KEY) return;
    cache = read();
    emit();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Hides (`hidden`) or shows project `id` in the sidebar. */
export function setProjectHidden(id: string, hidden: boolean) {
  const next = new Set(snapshot());
  if (hidden) next.add(id);
  else next.delete(id);
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify([...next]));
  } catch {
    // Storage unavailable (private mode, quota): the choice lasts until reload.
  }
  emit();
}

/** Ids of the projects hidden from the sidebar (none during server rendering). */
export function useHiddenProjects(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}
