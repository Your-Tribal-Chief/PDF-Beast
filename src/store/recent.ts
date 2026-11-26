import { createStore } from "./persist";

export interface RecentFile {
  path: string;
  name: string;
  openedAt: number;
}
export interface HistoryEntry {
  tool: string;
  inputs: string[];
  outputs: string[];
  at: number;
  ok: boolean;
  note?: string;
}

export const recent = createStore<{ files: RecentFile[] }>("recent", { files: [] });
export const history = createStore<{ entries: HistoryEntry[] }>("history", { entries: [] });

export function addRecent(path: string, name: string) {
  recent.set((s) => ({
    files: [{ path, name, openedAt: Date.now() }, ...s.files.filter((f) => f.path !== path)].slice(0, 30),
  }));
}
export function removeRecent(path: string) {
  recent.set((s) => ({ files: s.files.filter((f) => f.path !== path) }));
}
export function addHistory(e: HistoryEntry) {
  history.set((s) => ({ entries: [e, ...s.entries].slice(0, 200) }));
}

/** Per-document reading position, keyed by path. */
export const positions = createStore<Record<string, { page: number; zoom: string }>>("positions", {}, false);
/** Tabs open when the app last closed. */
export const session = createStore<{ tabs: string[]; active: string | null }>("session", { tabs: [], active: null });
