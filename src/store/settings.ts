import { createStore } from "./persist";

export type Theme = "system" | "light" | "dark";
export type ProcessingMode = "eco" | "balanced" | "performance" | "custom";

export interface Settings {
  theme: Theme;
  mode: ProcessingMode;
  customThreads: number;
  outputDir: string; // "" = same folder as the original
  readerDarkPages: boolean;
  restoreSession: boolean;
  rememberPosition: boolean;
  favorites: string[];
}

export const settings = createStore<Settings>("settings", {
  theme: "system",
  mode: "balanced",
  customThreads: 2,
  outputDir: "",
  readerDarkPages: false,
  restoreSession: true,
  rememberPosition: true,
  favorites: ["merge", "split", "compress", "rotate"],
});

let cpuCount = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 2 : 2;
export const setCpuCount = (n: number) => (cpuCount = Math.max(1, n));
export const getCpuCount = () => cpuCount;

/** Worker threads for native work (image recompression). */
export function threadsFor(s: Settings): number {
  switch (s.mode) {
    case "eco":
      return Math.max(1, Math.floor(cpuCount / 4));
    case "performance":
      return Math.max(1, cpuCount - 1);
    case "custom":
      return Math.min(cpuCount, Math.max(1, s.customThreads));
    default:
      return Math.max(1, Math.floor(cpuCount / 2));
  }
}

/** How many files a batch processes at once. */
export function parallelFilesFor(s: Settings): number {
  switch (s.mode) {
    case "eco":
      return 1;
    case "performance":
      return Math.min(4, Math.max(1, cpuCount - 1));
    case "custom":
      return Math.min(4, Math.max(1, s.customThreads));
    default:
      return Math.min(2, Math.max(1, Math.floor(cpuCount / 2)));
  }
}
