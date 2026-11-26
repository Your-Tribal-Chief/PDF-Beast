import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";

export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// ---------------------------------------------------------------- paths

export const sep = (p: string) => (p.includes("\\") && !p.includes("/") ? "\\" : "/");
export const fileName = (p: string) => p.split(/[\\/]/).pop() ?? p;
export const dirName = (p: string) => {
  const i = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  return i <= 0 ? p.slice(0, i + 1) : p.slice(0, i);
};
export const joinPath = (dir: string, name: string) => (dir.endsWith("/") || dir.endsWith("\\") ? dir + name : dir + sep(dir) + name);
export const stem = (name: string) => name.replace(/\.[^./\\]+$/, "");
export const ext = (name: string) => (/\.([^./\\]+)$/.exec(name)?.[1] ?? "").toLowerCase();

// ---------------------------------------------------------------- files

export async function readFile(path: string): Promise<Uint8Array> {
  const buf = await invoke<ArrayBuffer>("read_file", { path });
  return new Uint8Array(buf);
}

export async function writeFile(path: string, bytes: Uint8Array): Promise<void> {
  await invoke("write_file", bytes, { headers: { "x-path": encodeURIComponent(path) } });
}

export async function fileInfo(path: string) {
  return invoke<{ exists: boolean; size: number; is_dir: boolean }>("file_info", { path });
}

export async function makeDir(path: string) {
  await invoke("make_dir", { path });
}

export async function imageToPng(path: string): Promise<Uint8Array> {
  return new Uint8Array(await invoke<ArrayBuffer>("image_to_png", { path }));
}

export interface SystemInfo {
  cpus: number;
  os: string;
  arch: string;
  version: string;
}
export const systemInfo = () => invoke<SystemInfo>("system_info");
export const launchFiles = () => invoke<string[]>("launch_files");

export interface CompressReport {
  original_size: number;
  final_size: number;
  images_found: number;
  images_recompressed: number;
  kept_original: boolean;
  duration_ms: number;
}

export function compressPdf(args: {
  input: string;
  output: string;
  level: string;
  quality?: number;
  maxDimension?: number;
  stripMetadata: boolean;
  threads: number;
}) {
  return invoke<CompressReport>("compress_pdf", args);
}

/** Pick a name that doesn't exist yet: "name.pdf", "name (2).pdf", ... */
export async function uniquePath(dir: string, name: string): Promise<string> {
  const base = stem(name);
  const e = ext(name);
  for (let i = 1; i < 10000; i++) {
    const candidate = joinPath(dir, i === 1 ? name : `${base} (${i})${e ? "." + e : ""}`);
    if (!(await fileInfo(candidate)).exists) return candidate;
  }
  throw new Error("Couldn't find a free file name in the output folder.");
}

// ---------------------------------------------------------------- dialogs

const FILTERS = {
  pdf: [{ name: "PDF", extensions: ["pdf", "PDF"] }],
  image: [{ name: "Images", extensions: ["jpg", "jpeg", "png", "bmp", "tif", "tiff", "gif", "webp", "JPG", "JPEG", "PNG"] }],
};

export async function pickFiles(kind: "pdf" | "image", multiple: boolean): Promise<string[]> {
  const r = await open({ multiple, directory: false, filters: FILTERS[kind] });
  if (!r) return [];
  return Array.isArray(r) ? r : [r];
}

export async function pickFolder(): Promise<string | null> {
  const r = await open({ directory: true, multiple: false });
  return typeof r === "string" ? r : null;
}

export async function pickSavePath(defaultPath: string): Promise<string | null> {
  return save({ defaultPath, filters: FILTERS.pdf });
}

export async function revealInFolder(path: string) {
  try {
    await revealItemInDir(path);
  } catch {
    /* not fatal */
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && "message" in e) return String((e as Error).message);
  return String(e);
}
