import { useEffect, useState } from "react";

/** Tiny localStorage-backed state. Everything stays on this computer. */
export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem("pdfbeast:" + key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
export function loadRaw<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem("pdfbeast:" + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
export function persist(key: string, value: unknown) {
  try {
    localStorage.setItem("pdfbeast:" + key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable: settings just won't persist */
  }
}

type Listener = () => void;
export function createStore<T>(key: string, initial: T, merge = true) {
  let state: T = merge ? load(key, initial) : loadRaw(key, initial);
  const listeners = new Set<Listener>();
  return {
    get: () => state,
    set(next: T | ((s: T) => T)) {
      state = typeof next === "function" ? (next as (s: T) => T)(state) : next;
      persist(key, state);
      listeners.forEach((l) => l());
    },
    use(): T {
      const [, force] = useState(0);
      useEffect(() => {
        const l = () => force((n) => n + 1);
        listeners.add(l);
        return () => void listeners.delete(l);
      }, []);
      return state;
    },
  };
}
