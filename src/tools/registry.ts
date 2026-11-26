import {
  ArrowDownUp,
  Combine,
  Copy,
  Crop,
  FileImage,
  FilePlus2,
  FileText,
  FileType2,
  Hash,
  Images,
  Info,
  type LucideIcon,
  Minimize2,
  PanelBottom,
  RotateCw,
  Scaling,
  Scissors,
  Shuffle,
  Stamp,
  SquareDashed,
  Trash2,
  Eraser,
  FileOutput,
} from "lucide-react";
import { engine } from "../engine/client";
import type { Position } from "../engine/ops";
import { openPdf } from "../lib/pdfjs";
import {
  compressPdf,
  dirName,
  ext,
  fileName,
  formatBytes,
  imageToPng,
  joinPath,
  makeDir,
  readFile,
  stem,
  uniquePath,
  writeFile,
} from "../lib/tauri";
import { threadsFor, type Settings } from "../store/settings";

export type Category = "organize" | "convert" | "compress" | "edit";
export const CATEGORIES: { id: Category; name: string; blurb: string }[] = [
  { id: "organize", name: "Organize", blurb: "Merge, split, reorder and tidy pages" },
  { id: "edit", name: "Edit", blurb: "Stamp text, numbers, watermarks and details" },
  { id: "convert", name: "Convert", blurb: "Images in, images and text out" },
  { id: "compress", name: "Compress", blurb: "Make files smaller" },
];

export type Field =
  | { kind: "text"; key: string; label: string; default: string; placeholder?: string; help?: string; optional?: boolean }
  | { kind: "number"; key: string; label: string; default: number; min: number; max: number; step?: number; help?: string }
  | { kind: "select"; key: string; label: string; default: string; options: { value: string; label: string }[]; help?: string }
  | { kind: "color"; key: string; label: string; default: string }
  | { kind: "checkbox"; key: string; label: string; default: boolean; help?: string }
  | { kind: "file"; key: string; label: string; accept: "pdf"; help?: string };

export type Values = Record<string, string | number | boolean>;

export interface InputFile {
  path: string;
  name: string;
}

export interface RunContext {
  files: InputFile[];
  values: Values;
  settings: Settings;
  /** Folder outputs go to for a given input. */
  outDir: (input: InputFile) => string;
  progress: (fraction: number, note?: string) => void;
  cancelled: () => boolean;
}

export interface RunResult {
  outputs: string[];
  summary?: string;
}

export interface ToolDef {
  id: string;
  name: string;
  description: string;
  category: Category;
  icon: LucideIcon;
  accept: "pdf" | "image";
  /** "each": runs once per file (batch). "all": receives every file at once. */
  mode: "each" | "all";
  minFiles: number;
  fields: Field[];
  /** Show only when the predicate holds for current values. */
  visible?: Record<string, (v: Values) => boolean>;
  run: (ctx: RunContext) => Promise<RunResult>;
}

// ---------------------------------------------------------------- helpers

const s = (v: Values, k: string) => String(v[k] ?? "");
const n = (v: Values, k: string) => Number(v[k] ?? 0);

async function saveNext(ctx: RunContext, input: InputFile, name: string, bytes: Uint8Array): Promise<string> {
  const path = await uniquePath(ctx.outDir(input), name);
  if (path === input.path) throw new Error("Refusing to overwrite the original file.");
  await writeFile(path, bytes);
  return path;
}

/** Most page tools: read one PDF, run a worker op, save "<name>_<suffix>.pdf". */
function single(
  suffix: string,
  op: (bytes: Uint8Array, name: string, v: Values, ctx: RunContext) => Promise<Uint8Array>,
): ToolDef["run"] {
  return async (ctx) => {
    const f = ctx.files[0];
    ctx.progress(0.1, "Reading");
    const bytes = await readFile(f.path);
    ctx.progress(0.3, "Processing");
    const out = await op(bytes, f.name, ctx.values, ctx);
    ctx.progress(0.9, "Saving");
    const path = await saveNext(ctx, f, `${stem(f.name)}_${suffix}.pdf`, out);
    return { outputs: [path] };
  };
}

const rangesField = (label = "Pages", help = "Leave empty for all pages. Examples: 1-3, 5, 8-"): Field => ({
  kind: "text",
  key: "ranges",
  label,
  default: "",
  placeholder: "All pages",
  help,
  optional: true,
});

const POSITIONS: { value: Position; label: string }[] = [
  { value: "bottom-center", label: "Bottom centre" },
  { value: "bottom-right", label: "Bottom right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "top-center", label: "Top centre" },
  { value: "top-right", label: "Top right" },
  { value: "top-left", label: "Top left" },
];

const SIZE_OPTIONS = ["A4", "Letter", "Legal", "A3", "A5", "Tabloid"].map((x) => ({ value: x, label: x }));

function isJpeg(b: Uint8Array) {
  return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}
function isPng(b: Uint8Array) {
  return b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
}

async function renderPages(
  ctx: RunContext,
  onPage: (canvas: HTMLCanvasElement, page: number, total: number) => Promise<void>,
  ranges: string,
  dpi: number,
) {
  const f = ctx.files[0];
  const data = await readFile(f.path);
  const pdf = await openPdf(data).promise;
  try {
    const { parsePageSet } = await import("../lib/pages");
    const total = pdf.numPages;
    const set = ranges.trim() ? parsePageSet(ranges, total) : null;
    const list = Array.from({ length: total }, (_, i) => i).filter((i) => !set || set.has(i));
    for (let k = 0; k < list.length; k++) {
      if (ctx.cancelled()) throw new Error("Cancelled.");
      const page = await pdf.getPage(list[k] + 1);
      const vp = page.getViewport({ scale: dpi / 72 });
      if (vp.width * vp.height > 64e6) throw new Error(`Page ${list[k] + 1} is too large at ${dpi} DPI. Choose a lower resolution.`);
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      const c2d = canvas.getContext("2d")!;
      c2d.fillStyle = "#fff";
      c2d.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: c2d, viewport: vp }).promise;
      await onPage(canvas, list[k] + 1, list.length);
      canvas.width = canvas.height = 0; // free memory right away
      page.cleanup();
      ctx.progress((k + 1) / list.length, `Page ${k + 1} of ${list.length}`);
      await new Promise((r) => setTimeout(r, 0)); // keep the UI responsive
    }
  } finally {
    await pdf.destroy();
  }
}

function canvasBytes(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject) : reject(new Error("Could not encode image."))),
      type,
      quality,
    ),
  );
}

// ---------------------------------------------------------------- tools

export const TOOLS: ToolDef[] = [
  {
    id: "merge",
    name: "Merge PDF",
    description: "Combine several PDFs into one, in the order you choose.",
    category: "organize",
    icon: Combine,
    accept: "pdf",
    mode: "all",
    minFiles: 2,
    fields: [],
    async run(ctx) {
      const files = [];
      for (let i = 0; i < ctx.files.length; i++) {
        ctx.progress((i / ctx.files.length) * 0.6, `Reading ${ctx.files[i].name}`);
        files.push({ name: ctx.files[i].name, bytes: await readFile(ctx.files[i].path) });
      }
      ctx.progress(0.7, "Merging");
      const out = await engine.run("merge", files);
      const path = await saveNext(ctx, ctx.files[0], `${stem(ctx.files[0].name)}_merged.pdf`, out);
      return { outputs: [path] };
    },
  },
  {
    id: "split",
    name: "Split PDF",
    description: "Break a PDF into several files by ranges, every N pages, or page by page.",
    category: "organize",
    icon: Scissors,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [
      {
        kind: "select",
        key: "how",
        label: "Split",
        default: "ranges",
        options: [
          { value: "ranges", label: "By ranges, one file per range" },
          { value: "every", label: "Every N pages" },
          { value: "all", label: "Every page into its own file" },
        ],
      },
      { kind: "text", key: "ranges", label: "Ranges", default: "1-2, 3-", help: "Each comma-separated range becomes a file." },
      { kind: "number", key: "every", label: "Pages per file", default: 2, min: 1, max: 10000 },
    ],
    visible: { ranges: (v) => v.how === "ranges", every: (v) => v.how === "every" },
    async run(ctx) {
      const f = ctx.files[0];
      const bytes = await readFile(f.path);
      ctx.progress(0.3, "Splitting");
      const how = s(ctx.values, "how");
      const mode =
        how === "every"
          ? ({ kind: "every", every: n(ctx.values, "every") } as const)
          : how === "all"
            ? ({ kind: "all" } as const)
            : ({ kind: "ranges", ranges: s(ctx.values, "ranges") } as const);
      const parts = await engine.run("split", bytes, f.name, mode);
      const dir = joinPath(ctx.outDir(f), `${stem(f.name)}_split`);
      await makeDir(dir);
      const outputs: string[] = [];
      for (let i = 0; i < parts.length; i++) {
        const p = await uniquePath(dir, parts[i].name);
        await writeFile(p, parts[i].bytes);
        outputs.push(p);
        ctx.progress(0.5 + (0.5 * (i + 1)) / parts.length, `Saved ${i + 1} of ${parts.length}`);
      }
      return { outputs, summary: `${parts.length} files in ${fileName(dir)}` };
    },
  },
  {
    id: "extract",
    name: "Extract pages",
    description: "Pull chosen pages out into a new PDF.",
    category: "organize",
    icon: FileOutput,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [{ kind: "text", key: "ranges", label: "Pages to extract", default: "1", help: "Examples: 1-3, 5, 8-. Order is kept as typed." }],
    run: single("extract", (b, name, v) => engine.run("extractPages", b, name, s(v, "ranges"))),
  },
  {
    id: "remove",
    name: "Remove pages",
    description: "Delete pages you don't need.",
    category: "organize",
    icon: Trash2,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [{ kind: "text", key: "ranges", label: "Pages to remove", default: "", placeholder: "e.g. 2, 5-7" }],
    run: single("removed", (b, name, v) => engine.run("removePages", b, name, s(v, "ranges"))),
  },
  {
    id: "reorder",
    name: "Rearrange pages",
    description: "Put pages in a new order, for example 3, 1, 2, 4-.",
    category: "organize",
    icon: Shuffle,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [{ kind: "text", key: "order", label: "New order", default: "", placeholder: "e.g. 3, 1, 2, 4-", help: "List every page once. Ranges like 4- mean 4 to the end." }],
    run: single("reordered", (b, name, v) => engine.run("reorderPages", b, name, s(v, "order"))),
  },
  {
    id: "reverse",
    name: "Reverse page order",
    description: "Flip the page order, last page first.",
    category: "organize",
    icon: ArrowDownUp,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [],
    run: single("reversed", (b, name) => engine.run("reversePages", b, name)),
  },
  {
    id: "rotate",
    name: "Rotate PDF",
    description: "Turn all pages or selected pages by 90°, 180° or 270°.",
    category: "organize",
    icon: RotateCw,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [
      {
        kind: "select",
        key: "angle",
        label: "Rotate",
        default: "90",
        options: [
          { value: "90", label: "90° clockwise" },
          { value: "180", label: "180°" },
          { value: "270", label: "90° counter-clockwise" },
        ],
      },
      rangesField(),
    ],
    run: single("rotated", (b, name, v) => engine.run("rotatePages", b, name, Number(v.angle) as 90 | 180 | 270, s(v, "ranges"))),
  },
  {
    id: "duplicate",
    name: "Duplicate pages",
    description: "Repeat chosen pages right after themselves.",
    category: "organize",
    icon: Copy,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [
      { kind: "text", key: "ranges", label: "Pages to duplicate", default: "1" },
      { kind: "number", key: "copies", label: "Extra copies of each", default: 1, min: 1, max: 50 },
    ],
    run: single("duplicated", (b, name, v) => engine.run("duplicatePages", b, name, s(v, "ranges"), n(v, "copies"))),
  },
  {
    id: "blank",
    name: "Add blank pages",
    description: "Insert empty pages after the pages you choose.",
    category: "organize",
    icon: SquareDashed,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [
      { kind: "text", key: "after", label: "After pages", default: "", placeholder: "At the end", optional: true, help: "Leave empty to add at the end." },
      { kind: "number", key: "count", label: "Blank pages at each spot", default: 1, min: 1, max: 100 },
    ],
    run: single("blank", (b, name, v) => engine.run("addBlankPages", b, name, s(v, "after"), n(v, "count"))),
  },
  {
    id: "insert",
    name: "Insert PDF",
    description: "Insert all pages of another PDF at a chosen position.",
    category: "organize",
    icon: FilePlus2,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [
      { kind: "file", key: "other", label: "PDF to insert", accept: "pdf" },
      { kind: "number", key: "after", label: "Insert after page", default: 0, min: 0, max: 100000, help: "0 puts it before the first page." },
    ],
    async run(ctx) {
      const f = ctx.files[0];
      const otherPath = s(ctx.values, "other");
      if (!otherPath) throw new Error("Choose the PDF to insert.");
      const [a, b] = await Promise.all([readFile(f.path), readFile(otherPath)]);
      const out = await engine.run("insertPdf", a, f.name, b, fileName(otherPath), n(ctx.values, "after"));
      return { outputs: [await saveNext(ctx, f, `${stem(f.name)}_inserted.pdf`, out)] };
    },
  },
  {
    id: "crop",
    name: "Crop PDF",
    description: "Trim page margins. Sizes are in points (72 points = 1 inch).",
    category: "organize",
    icon: Crop,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [
      { kind: "number", key: "top", label: "Top", default: 36, min: 0, max: 5000 },
      { kind: "number", key: "right", label: "Right", default: 36, min: 0, max: 5000 },
      { kind: "number", key: "bottom", label: "Bottom", default: 36, min: 0, max: 5000 },
      { kind: "number", key: "left", label: "Left", default: 36, min: 0, max: 5000 },
      rangesField(),
    ],
    run: single("cropped", (b, name, v) =>
      engine.run("cropPages", b, name, { top: n(v, "top"), right: n(v, "right"), bottom: n(v, "bottom"), left: n(v, "left") }, s(v, "ranges")),
    ),
  },
  {
    id: "resize",
    name: "Resize pages",
    description: "Fit every page onto a standard paper size, keeping each page's orientation.",
    category: "organize",
    icon: Scaling,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [
      { kind: "select", key: "size", label: "Paper size", default: "A4", options: SIZE_OPTIONS },
      { kind: "number", key: "margin", label: "Margin (points)", default: 0, min: 0, max: 200 },
    ],
    run: single("resized", (b, name, v) => engine.run("resizePages", b, name, s(v, "size"), n(v, "margin"))),
  },
  {
    id: "numbers",
    name: "Add page numbers",
    description: "Number pages, with a format like “Page {page} of {total}”.",
    category: "edit",
    icon: Hash,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [
      { kind: "text", key: "text", label: "Format", default: "{page}", help: "Use {page}, {total} and {date}." },
      { kind: "select", key: "position", label: "Position", default: "bottom-center", options: POSITIONS },
      { kind: "number", key: "startAt", label: "First number", default: 1, min: 0, max: 100000 },
      { kind: "number", key: "size", label: "Font size", default: 11, min: 4, max: 72 },
      { kind: "number", key: "margin", label: "Distance from edge (points)", default: 24, min: 0, max: 300 },
      { kind: "color", key: "color", label: "Colour", default: "#222222" },
      rangesField("Pages to number"),
    ],
    run: single("numbered", (b, name, v) =>
      engine.run("stampText", b, name, {
        text: s(v, "text"),
        position: s(v, "position") as Position,
        size: n(v, "size"),
        margin: n(v, "margin"),
        color: s(v, "color"),
        startAt: n(v, "startAt"),
        ranges: s(v, "ranges"),
      }),
    ),
  },
  {
    id: "header-footer",
    name: "Add header or footer",
    description: "Stamp a line of text at the top or bottom of each page.",
    category: "edit",
    icon: PanelBottom,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [
      { kind: "text", key: "text", label: "Text", default: "Confidential draft — {date}", help: "You can use {page}, {total} and {date}." },
      { kind: "select", key: "position", label: "Position", default: "top-center", options: POSITIONS },
      { kind: "number", key: "size", label: "Font size", default: 10, min: 4, max: 72 },
      { kind: "number", key: "margin", label: "Distance from edge (points)", default: 20, min: 0, max: 300 },
      { kind: "color", key: "color", label: "Colour", default: "#444444" },
      rangesField(),
    ],
    run: single("stamped", (b, name, v) =>
      engine.run("stampText", b, name, {
        text: s(v, "text"),
        position: s(v, "position") as Position,
        size: n(v, "size"),
        margin: n(v, "margin"),
        color: s(v, "color"),
        startAt: 1,
        ranges: s(v, "ranges"),
      }),
    ),
  },
  {
    id: "watermark",
    name: "Add watermark",
    description: "Place large, semi-transparent text across pages.",
    category: "edit",
    icon: Stamp,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [
      { kind: "text", key: "text", label: "Watermark text", default: "CONFIDENTIAL" },
      { kind: "number", key: "angle", label: "Angle (degrees)", default: 45, min: -180, max: 180 },
      { kind: "number", key: "opacity", label: "Opacity (%)", default: 20, min: 2, max: 100 },
      { kind: "number", key: "size", label: "Font size (0 = automatic)", default: 0, min: 0, max: 400 },
      { kind: "color", key: "color", label: "Colour", default: "#c62828" },
      rangesField(),
    ],
    run: single("watermarked", (b, name, v) =>
      engine.run("watermark", b, name, {
        text: s(v, "text"),
        size: n(v, "size"),
        opacity: n(v, "opacity") / 100,
        angle: n(v, "angle"),
        color: s(v, "color"),
        ranges: s(v, "ranges"),
      }),
    ),
  },
  {
    id: "metadata",
    name: "Edit document details",
    description: "Change the title, author, subject and keywords stored in the PDF.",
    category: "edit",
    icon: Info,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [
      { kind: "text", key: "title", label: "Title", default: "", optional: true },
      { kind: "text", key: "author", label: "Author", default: "", optional: true },
      { kind: "text", key: "subject", label: "Subject", default: "", optional: true },
      { kind: "text", key: "keywords", label: "Keywords", default: "", optional: true, help: "Separate with commas." },
      { kind: "text", key: "creator", label: "Created with", default: "", optional: true },
    ],
    run: single("details", (b, name, v) =>
      engine.run("setMetadata", b, name, {
        title: s(v, "title"),
        author: s(v, "author"),
        subject: s(v, "subject"),
        keywords: s(v, "keywords"),
        creator: s(v, "creator"),
      }),
    ),
  },
  {
    id: "strip-metadata",
    name: "Remove document details",
    description: "Strip the title, author, software names and XMP metadata.",
    category: "edit",
    icon: Eraser,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [],
    run: single("clean", (b, name) => engine.run("stripMetadata", b, name)),
  },
  {
    id: "compress",
    name: "Compress PDF",
    description: "Shrink image-heavy PDFs and tidy the file structure.",
    category: "compress",
    icon: Minimize2,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [
      {
        kind: "select",
        key: "level",
        label: "Compression",
        default: "recommended",
        options: [
          { value: "recommended", label: "Recommended: good quality, smaller file" },
          { value: "low", label: "Light: best image quality" },
          { value: "extreme", label: "Strong: smallest file, lower image quality" },
          { value: "lossless", label: "Lossless: structure only, images untouched" },
          { value: "custom", label: "Custom" },
        ],
      },
      { kind: "number", key: "quality", label: "JPEG quality", default: 70, min: 10, max: 100 },
      { kind: "number", key: "maxDimension", label: "Longest image side (pixels, 0 = keep)", default: 2000, min: 0, max: 20000 },
      { kind: "checkbox", key: "strip", label: "Also remove document details (title, author, software)", default: false },
    ],
    visible: { quality: (v) => v.level === "custom", maxDimension: (v) => v.level === "custom" },
    async run(ctx) {
      const f = ctx.files[0];
      const out = await uniquePath(ctx.outDir(f), `${stem(f.name)}_compressed.pdf`);
      ctx.progress(0.2, "Compressing images");
      const r = await compressPdf({
        input: f.path,
        output: out,
        level: s(ctx.values, "level"),
        quality: n(ctx.values, "quality"),
        maxDimension: n(ctx.values, "maxDimension"),
        stripMetadata: Boolean(ctx.values.strip),
        threads: threadsFor(ctx.settings),
      });
      const pct = r.original_size ? (100 * (r.original_size - r.final_size)) / r.original_size : 0;
      const summary = r.kept_original
        ? `Already compact. Kept the original content (${formatBytes(r.original_size)}).`
        : `${formatBytes(r.original_size)} → ${formatBytes(r.final_size)} (${pct.toFixed(1)}% smaller, ${r.images_recompressed} of ${r.images_found} images re-encoded, ${(r.duration_ms / 1000).toFixed(1)} s)`;
      return { outputs: [out], summary };
    },
  },
  {
    id: "images-to-pdf",
    name: "Images to PDF",
    description: "Turn JPG, PNG, BMP, TIFF, GIF or WebP images into one PDF.",
    category: "convert",
    icon: Images,
    accept: "image",
    mode: "all",
    minFiles: 1,
    fields: [
      {
        kind: "select",
        key: "size",
        label: "Page size",
        default: "A4",
        options: [{ value: "fit", label: "Same as each image" }, ...SIZE_OPTIONS],
      },
      { kind: "number", key: "margin", label: "Margin (points)", default: 24, min: 0, max: 200 },
    ],
    async run(ctx) {
      const images = [];
      for (let i = 0; i < ctx.files.length; i++) {
        if (ctx.cancelled()) throw new Error("Cancelled.");
        const f = ctx.files[i];
        ctx.progress((i / ctx.files.length) * 0.7, `Reading ${f.name}`);
        let bytes = await readFile(f.path);
        let kind: "jpg" | "png";
        if (isJpeg(bytes)) kind = "jpg";
        else if (isPng(bytes)) kind = "png";
        else {
          bytes = await imageToPng(f.path);
          kind = "png";
        }
        images.push({ name: f.name, bytes, kind });
      }
      ctx.progress(0.8, "Building PDF");
      const out = await engine.run("imagesToPdf", images, s(ctx.values, "size"), n(ctx.values, "margin"));
      return { outputs: [await saveNext(ctx, ctx.files[0], `${stem(ctx.files[0].name)}.pdf`, out)] };
    },
  },
  {
    id: "pdf-to-jpg",
    name: "PDF to JPG",
    description: "Save each page as a JPG image.",
    category: "convert",
    icon: FileImage,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [
      { kind: "number", key: "dpi", label: "Resolution (DPI)", default: 150, min: 36, max: 600 },
      { kind: "number", key: "quality", label: "JPG quality (%)", default: 90, min: 10, max: 100 },
      rangesField(),
    ],
    run: (ctx) => pdfToImages(ctx, "jpg"),
  },
  {
    id: "pdf-to-png",
    name: "PDF to PNG",
    description: "Save each page as a lossless PNG image.",
    category: "convert",
    icon: FileType2,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [{ kind: "number", key: "dpi", label: "Resolution (DPI)", default: 150, min: 36, max: 600 }, rangesField()],
    run: (ctx) => pdfToImages(ctx, "png"),
  },
  {
    id: "pdf-to-text",
    name: "PDF to text",
    description: "Pull the text out of a PDF into a .txt file. Scanned pages have no text until OCR arrives.",
    category: "convert",
    icon: FileText,
    accept: "pdf",
    mode: "each",
    minFiles: 1,
    fields: [{ kind: "checkbox", key: "markers", label: "Mark where each page starts", default: true }],
    async run(ctx) {
      const f = ctx.files[0];
      const pdf = await openPdf(await readFile(f.path)).promise;
      const parts: string[] = [];
      let chars = 0;
      try {
        for (let i = 1; i <= pdf.numPages; i++) {
          if (ctx.cancelled()) throw new Error("Cancelled.");
          const page = await pdf.getPage(i);
          const tc = await page.getTextContent();
          let text = "";
          for (const it of tc.items) {
            if (!("str" in it)) continue;
            text += it.str + (it.hasEOL ? "\n" : "");
          }
          chars += text.trim().length;
          parts.push(ctx.values.markers ? `--- Page ${i} ---\n${text.trim()}\n` : text.trim() + "\n");
          page.cleanup();
          ctx.progress(i / pdf.numPages, `Page ${i} of ${pdf.numPages}`);
        }
      } finally {
        await pdf.destroy();
      }
      const bytes = new TextEncoder().encode(parts.join("\n"));
      const out = await uniquePath(ctx.outDir(f), `${stem(f.name)}.txt`);
      await writeFile(out, bytes);
      return {
        outputs: [out],
        summary: chars === 0 ? "No text found. This looks like a scanned PDF; text extraction needs OCR, which is planned." : `${chars.toLocaleString()} characters extracted.`,
      };
    },
  },
];

async function pdfToImages(ctx: RunContext, kind: "jpg" | "png"): Promise<RunResult> {
  const f = ctx.files[0];
  const dir = joinPath(ctx.outDir(f), `${stem(f.name)}_${kind}`);
  await makeDir(dir);
  const outputs: string[] = [];
  const quality = n(ctx.values, "quality") / 100 || 0.9;
  await renderPages(
    ctx,
    async (canvas, page) => {
      const bytes = await canvasBytes(canvas, kind === "jpg" ? "image/jpeg" : "image/png", kind === "jpg" ? quality : undefined);
      const p = await uniquePath(dir, `${stem(f.name)}_page-${String(page).padStart(3, "0")}.${kind}`);
      await writeFile(p, bytes);
      outputs.push(p);
    },
    s(ctx.values, "ranges"),
    n(ctx.values, "dpi"),
  );
  return { outputs, summary: `${outputs.length} images in ${fileName(dir)}` };
}

export const toolById = (id: string) => TOOLS.find((t) => t.id === id);

export function defaultValues(t: ToolDef): Values {
  const v: Values = {};
  for (const f of t.fields) if (f.kind !== "file") v[f.key] = f.default;
  return v;
}

export function outputDirFor(settings: Settings) {
  return (input: InputFile) => settings.outputDir || dirName(input.path);
}

export const ACCEPT_EXT = {
  pdf: ["pdf"],
  image: ["jpg", "jpeg", "png", "bmp", "tif", "tiff", "gif", "webp"],
};
export const accepts = (t: ToolDef, path: string) => ACCEPT_EXT[t.accept].includes(ext(path));
