import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Info,
  ListTree,
  LayoutGrid,
  Maximize,
  Minus,
  Moon,
  Plus,
  RotateCw,
  Search,
  X,
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openPdf, pdfjs, type PDFDocumentProxy } from "../lib/pdfjs";
import { errorText, fileInfo, formatBytes, readFile } from "../lib/tauri";
import { positions, addRecent } from "../store/recent";
import { settings } from "../store/settings";

const GAP = 12;
const PAD = 24;
type Zoom = "width" | "page" | number;
type Panel = "thumbs" | "outline" | "search" | null;

interface Size {
  w: number;
  h: number;
}

export function Viewer({ path, name }: { path: string; name: string }) {
  const cfg = settings.use();
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pw, setPw] = useState<{ retry: boolean; submit: (p: string) => void } | null>(null);
  const [sizes, setSizes] = useState<Size[]>([]); // at scale 1, document rotation applied
  const [zoom, setZoom] = useState<Zoom>(() => {
    const z = positions.get()[path]?.zoom;
    return z === "width" || z === "page" || !z ? ((z as Zoom) ?? "width") : Number(z);
  });
  const [viewRot, setViewRot] = useState(0);
  const [panel, setPanel] = useState<Panel>(null);
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [query, setQuery] = useState("");
  const [showInfo, setShowInfo] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ w: 800, h: 600, top: 0 });
  const restored = useRef(false);

  // ---------------------------------------------------------------- load
  useEffect(() => {
    let destroyed = false;
    let doc: PDFDocumentProxy | null = null;
    setPdf(null);
    setError(null);
    (async () => {
      const data = await readFile(path);
      const task = openPdf(data);
      task.onPassword = (update: (p: string) => void, reason: number) => {
        setPw({ retry: reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD, submit: (p) => (setPw(null), update(p)) });
      };
      doc = await task.promise;
      if (destroyed) return void doc.destroy();
      addRecent(path, name);
      const first = await doc.getPage(1);
      const vp = first.getViewport({ scale: 1 });
      // Assume every page matches page 1, then correct sizes in the background.
      setSizes(Array.from({ length: doc.numPages }, () => ({ w: vp.width, h: vp.height })));
      setPdf(doc);
      const real: Size[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        if (destroyed) return;
        const p = await doc.getPage(i);
        const v = p.getViewport({ scale: 1 });
        real.push({ w: v.width, h: v.height });
        if (i % 50 === 0 || i === doc.numPages) {
          const snapshot = real.slice();
          setSizes((cur) => cur.map((s, k) => snapshot[k] ?? s));
          await new Promise((r) => setTimeout(r, 0));
        }
      }
    })().catch((e) => !destroyed && setError(errorText(e)));
    return () => {
      destroyed = true;
      void doc?.destroy();
    };
  }, [path, name]);

  // ---------------------------------------------------------------- layout
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewport((v) => ({ ...v, w: el.clientWidth, h: el.clientHeight })));
    ro.observe(el);
    setViewport({ w: el.clientWidth, h: el.clientHeight, top: el.scrollTop });
    return () => ro.disconnect();
  }, [pdf]);

  const rotated = useMemo(() => sizes.map((s) => (viewRot % 180 ? { w: s.h, h: s.w } : s)), [sizes, viewRot]);
  const ref = rotated[Math.max(0, page - 1)] ?? rotated[0] ?? { w: 612, h: 792 };
  const scale = useMemo(() => {
    if (typeof zoom === "number") return zoom;
    const fitW = (viewport.w - 2 * PAD) / ref.w;
    if (zoom === "width") return Math.max(0.1, Math.min(fitW, 6));
    return Math.max(0.1, Math.min(fitW, (viewport.h - 2 * GAP) / ref.h));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, viewport.w, viewport.h, ref.w, ref.h]);

  const offsets = useMemo(() => {
    const o = new Array<number>(rotated.length + 1);
    o[0] = GAP;
    for (let i = 0; i < rotated.length; i++) o[i + 1] = o[i] + rotated[i].h * scale + GAP;
    return o;
  }, [rotated, scale]);
  const totalH = offsets[rotated.length] ?? 0;
  const maxW = rotated.reduce((m, s) => Math.max(m, s.w), 0) * scale;

  const pageAt = useCallback(
    (y: number) => {
      let lo = 0;
      let hi = rotated.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (offsets[mid] <= y) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    },
    [offsets, rotated.length],
  );

  const onScroll = () => {
    const el = scroller.current!;
    setViewport((v) => ({ ...v, top: el.scrollTop }));
    const p = pageAt(el.scrollTop + el.clientHeight / 3) + 1;
    if (p !== page) {
      setPage(p);
      setPageInput(String(p));
    }
  };

  const goTo = useCallback(
    (p: number) => {
      const el = scroller.current;
      if (!el || !rotated.length) return;
      const n = Math.min(Math.max(1, p), rotated.length);
      el.scrollTop = offsets[n - 1] - GAP;
      setPage(n);
      setPageInput(String(n));
    },
    [offsets, rotated.length],
  );

  // keep the current page in view when zoom or rotation changes
  const anchor = useRef(page);
  anchor.current = page;
  useLayoutEffect(() => {
    if (restored.current) goTo(anchor.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scale, viewRot]);

  // restore reading position once
  useEffect(() => {
    if (!pdf || restored.current || !rotated.length) return;
    restored.current = true;
    const saved = cfg.rememberPosition ? positions.get()[path] : undefined;
    if (saved?.page && saved.page > 1) requestAnimationFrame(() => goTo(saved.page));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdf, rotated.length]);

  useEffect(() => {
    if (!pdf || !cfg.rememberPosition) return;
    const t = setTimeout(() => positions.set((s) => ({ ...s, [path]: { page, zoom: String(zoom) } })), 400);
    return () => clearTimeout(t);
  }, [page, zoom, pdf, path, cfg.rememberPosition]);

  // ---------------------------------------------------------------- zoom helpers
  const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
  const zoomBy = (dir: 1 | -1) => {
    const cur = scale;
    const next = dir > 0 ? STEPS.find((s) => s > cur + 0.01) ?? 5 : [...STEPS].reverse().find((s) => s < cur - 0.01) ?? 0.25;
    setZoom(next);
  };

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const inField = (e.target as HTMLElement)?.closest("input, textarea, select");
      if (mod && (e.key === "=" || e.key === "+")) (e.preventDefault(), zoomBy(1));
      else if (mod && e.key === "-") (e.preventDefault(), zoomBy(-1));
      else if (mod && e.key === "0") (e.preventDefault(), setZoom("width"));
      else if (mod && e.key.toLowerCase() === "f") (e.preventDefault(), setPanel("search"));
      else if (e.key === "F11") (e.preventDefault(), void toggleFullscreen());
      else if (!inField && (e.key === "ArrowRight" || e.key === "n")) goTo(page + 1);
      else if (!inField && (e.key === "ArrowLeft" || e.key === "p")) goTo(page - 1);
      else if (!inField && e.key === "Home") (e.preventDefault(), goTo(1));
      else if (!inField && e.key === "End") (e.preventDefault(), goTo(rotated.length));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---------------------------------------------------------------- visible range
  const first = rotated.length ? Math.max(0, pageAt(viewport.top) - 1) : 0;
  const last = rotated.length ? Math.min(rotated.length - 1, pageAt(viewport.top + viewport.h) + 1) : -1;
  const dark = cfg.readerDarkPages;

  if (error) {
    return (
      <div className="grid h-full place-items-center p-8 text-center">
        <div>
          <p className="text-lg font-medium">{name} couldn't be opened.</p>
          <p className="mt-2 max-w-md text-muted">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* toolbar */}
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line bg-panel px-2">
        <ToolBtn label="Thumbnails" active={panel === "thumbs"} onClick={() => setPanel(panel === "thumbs" ? null : "thumbs")}>
          <LayoutGrid size={17} />
        </ToolBtn>
        <ToolBtn label="Contents" active={panel === "outline"} onClick={() => setPanel(panel === "outline" ? null : "outline")}>
          <ListTree size={17} />
        </ToolBtn>
        <ToolBtn label="Search (Ctrl+F)" active={panel === "search"} onClick={() => setPanel(panel === "search" ? null : "search")}>
          <Search size={17} />
        </ToolBtn>
        <div className="mx-2 h-5 w-px bg-line" />
        <ToolBtn label="Previous page" onClick={() => goTo(page - 1)} disabled={page <= 1}>
          <ChevronLeft size={18} />
        </ToolBtn>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const n = parseInt(pageInput, 10);
            if (n) goTo(n);
          }}
          className="flex items-center gap-1 text-sm"
        >
          <input
            aria-label="Page number"
            className="h-7 w-12 rounded border border-line bg-bg px-1 text-center tabular-nums"
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ""))}
          />
          <span className="tabular-nums text-muted">/ {rotated.length || "–"}</span>
        </form>
        <ToolBtn label="Next page" onClick={() => goTo(page + 1)} disabled={page >= rotated.length}>
          <ChevronRight size={18} />
        </ToolBtn>
        <div className="mx-2 h-5 w-px bg-line" />
        <ToolBtn label="Zoom out (Ctrl+−)" onClick={() => zoomBy(-1)}>
          <Minus size={17} />
        </ToolBtn>
        <select
          aria-label="Zoom"
          className="h-7 rounded border border-line bg-bg px-1 text-sm"
          value={typeof zoom === "number" ? "custom" : zoom}
          onChange={(e) => setZoom(e.target.value === "width" || e.target.value === "page" ? e.target.value : Number(e.target.value))}
        >
          <option value="width">Fit width</option>
          <option value="page">Fit page</option>
          {typeof zoom === "number" && <option value="custom">{Math.round(scale * 100)}%</option>}
          {[0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((z) => (
            <option key={z} value={z}>
              {z * 100}%
            </option>
          ))}
        </select>
        <ToolBtn label="Zoom in (Ctrl+=)" onClick={() => zoomBy(1)}>
          <Plus size={17} />
        </ToolBtn>
        <div className="mx-2 h-5 w-px bg-line" />
        <ToolBtn label="Rotate view" onClick={() => setViewRot((r) => (r + 90) % 360)}>
          <RotateCw size={17} />
        </ToolBtn>
        <ToolBtn label="Dark pages" active={dark} onClick={() => settings.set((s) => ({ ...s, readerDarkPages: !s.readerDarkPages }))}>
          <Moon size={17} />
        </ToolBtn>
        <div className="ml-auto flex items-center gap-1">
          <ToolBtn label="Document properties" onClick={() => setShowInfo(true)}>
            <Info size={17} />
          </ToolBtn>
          <ToolBtn label="Full screen (F11)" onClick={() => void toggleFullscreen()}>
            <Maximize size={17} />
          </ToolBtn>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {panel && pdf && (
          <aside className="flex w-64 shrink-0 flex-col border-r border-line bg-panel">
            {panel === "thumbs" && <Thumbnails pdf={pdf} sizes={rotated} rotation={viewRot} current={page} onPick={goTo} dark={dark} />}
            {panel === "outline" && <Outline pdf={pdf} onPick={goTo} />}
            {panel === "search" && <SearchPanel pdf={pdf} query={query} setQuery={setQuery} onPick={goTo} current={page} />}
          </aside>
        )}
        <div ref={scroller} onScroll={onScroll} className="relative min-w-0 flex-1 overflow-auto bg-sunk" tabIndex={0}>
          {pw && <PasswordPrompt retry={pw.retry} onSubmit={pw.submit} name={name} />}
          {!pdf && !pw && <div className="grid h-full place-items-center text-muted">Opening {name}…</div>}
          {pdf && (
            <div style={{ height: totalH, width: Math.max(maxW + 2 * PAD, viewport.w) }} className="relative">
              {Array.from({ length: Math.max(0, last - first + 1) }, (_, k) => first + k).map((i) => (
                <PageView
                  key={i}
                  pdf={pdf}
                  num={i + 1}
                  scale={scale}
                  rotation={viewRot}
                  top={offsets[i]}
                  width={rotated[i].w * scale}
                  height={rotated[i].h * scale}
                  containerWidth={Math.max(maxW + 2 * PAD, viewport.w)}
                  query={panel === "search" ? query : ""}
                  dark={dark}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      {showInfo && pdf && <Properties pdf={pdf} path={path} onClose={() => setShowInfo(false)} />}
    </div>
  );
}

async function toggleFullscreen() {
  try {
    const w = getCurrentWindow();
    await w.setFullscreen(!(await w.isFullscreen()));
  } catch {
    /* not available outside the desktop app */
  }
}

function ToolBtn(props: { label: string; onClick: () => void; children: React.ReactNode; active?: boolean; disabled?: boolean }) {
  return (
    <button
      title={props.label}
      aria-label={props.label}
      aria-pressed={props.active}
      disabled={props.disabled}
      onClick={props.onClick}
      className={`grid h-8 w-8 place-items-center rounded-md text-ink/80 hover:bg-sunk disabled:opacity-35 ${props.active ? "bg-accent/12 text-accent" : ""}`}
    >
      {props.children}
    </button>
  );
}

// ------------------------------------------------------------------ page

function PageView(props: {
  pdf: PDFDocumentProxy;
  num: number;
  scale: number;
  rotation: number;
  top: number;
  width: number;
  height: number;
  containerWidth: number;
  query: string;
  dark: boolean;
}) {
  const { pdf, num, scale, rotation, query } = props;
  const canvasBox = useRef<HTMLDivElement>(null);
  const textBox = useRef<HTMLDivElement>(null);
  const divs = useRef<HTMLElement[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    let tl: InstanceType<typeof pdfjs.TextLayer> | null = null;
    const timer = setTimeout(async () => {
      try {
        const page = await pdf.getPage(num);
        if (cancelled) return;
        const vp = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 });
        let out = window.devicePixelRatio || 1;
        const MAX = 16_000_000;
        if (vp.width * vp.height * out * out > MAX) out = Math.sqrt(MAX / (vp.width * vp.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(vp.width * out);
        canvas.height = Math.floor(vp.height * out);
        canvas.style.width = `${Math.floor(vp.width)}px`;
        canvas.style.height = `${Math.floor(vp.height)}px`;
        const ctx = canvas.getContext("2d", { alpha: false })!;
        task = page.render({ canvasContext: ctx, viewport: vp, transform: out !== 1 ? [out, 0, 0, out, 0, 0] : undefined });
        await task.promise;
        if (cancelled) return;
        canvasBox.current?.replaceChildren(canvas);
        setReady(true);
        const tbox = textBox.current;
        if (!tbox) return;
        tbox.replaceChildren();
        tl = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: tbox, viewport: vp });
        await tl.render();
        if (cancelled) return;
        divs.current = tl.textDivs;
        applyHighlights(divs.current, query);
      } catch (e) {
        if ((e as Error)?.name !== "RenderingCancelledException" && !cancelled) console.warn(`page ${num}:`, e);
      }
    }, 30); // short debounce: skip pages that fly past while scrolling fast
    return () => {
      cancelled = true;
      clearTimeout(timer);
      task?.cancel();
      tl?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdf, num, scale, rotation]);

  useEffect(() => applyHighlights(divs.current, query), [query]);

  const left = Math.max(PAD, (props.containerWidth - props.width) / 2);
  return (
    <div
      className="absolute bg-white shadow-[0_1px_3px_rgb(0_0_0/0.18)]"
      style={{ top: props.top, left, width: props.width, height: props.height, ["--scale-factor" as string]: scale }}
      data-page={num}
    >
      <div ref={canvasBox} className={`absolute inset-0 ${props.dark ? "invert hue-rotate-180" : ""}`} />
      {!ready && <div className="absolute inset-0 grid place-items-center text-sm text-neutral-400">{num}</div>}
      <div ref={textBox} className="textLayer" />
    </div>
  );
}

function applyHighlights(divs: HTMLElement[], query: string) {
  const q = query.trim().toLowerCase();
  for (const d of divs) {
    const original = d.dataset.text ?? d.textContent ?? "";
    if (d.dataset.text === undefined) d.dataset.text = original;
    if (!q || !original.toLowerCase().includes(q)) {
      if (d.childElementCount) d.textContent = original;
      continue;
    }
    const lower = original.toLowerCase();
    const frag = document.createDocumentFragment();
    let i = 0;
    for (;;) {
      const j = lower.indexOf(q, i);
      if (j < 0) break;
      if (j > i) frag.append(original.slice(i, j));
      const mark = document.createElement("span");
      mark.className = "highlight";
      mark.textContent = original.slice(j, j + q.length);
      frag.append(mark);
      i = j + q.length;
    }
    if (i < original.length) frag.append(original.slice(i));
    d.replaceChildren(frag);
  }
}

// ------------------------------------------------------------------ thumbnails

function Thumbnails(props: { pdf: PDFDocumentProxy; sizes: Size[]; rotation: number; current: number; onPick: (p: number) => void; dark: boolean }) {
  const { sizes } = props;
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [h, setH] = useState(600);
  const W = 150;
  const rowH = (s: Size) => (s.h / s.w) * W + 34;
  const offs = useMemo(() => {
    const o = [0];
    for (const s of sizes) o.push(o[o.length - 1] + rowH(s));
    return o;
  }, [sizes]);
  useLayoutEffect(() => setH(box.current?.clientHeight ?? 600), []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const y = offs[props.current - 1];
    if (y < el.scrollTop || y > el.scrollTop + el.clientHeight - 100) el.scrollTop = y - 40;
  }, [props.current, offs]);
  const idx = (y: number) => {
    let lo = 0;
    let hi = sizes.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (offs[m] <= y) lo = m;
      else hi = m - 1;
    }
    return lo;
  };
  const a = Math.max(0, idx(top) - 2);
  const b = Math.min(sizes.length - 1, idx(top + h) + 2);
  return (
    <div ref={box} className="relative flex-1 overflow-auto" onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
      <div style={{ height: offs[sizes.length] }} className="relative">
        {Array.from({ length: Math.max(0, b - a + 1) }, (_, k) => a + k).map((i) => (
          <button
            key={i}
            onClick={() => props.onPick(i + 1)}
            className="absolute left-0 right-0 flex flex-col items-center pt-3"
            style={{ top: offs[i] }}
            aria-label={`Page ${i + 1}`}
          >
            <Thumb pdf={props.pdf} num={i + 1} width={W} height={(sizes[i].h / sizes[i].w) * W} rotation={props.rotation} selected={props.current === i + 1} dark={props.dark} />
            <span className={`mt-1 text-xs tabular-nums ${props.current === i + 1 ? "font-semibold text-accent" : "text-muted"}`}>{i + 1}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Thumb(props: { pdf: PDFDocumentProxy; num: number; width: number; height: number; rotation: number; selected: boolean; dark: boolean }) {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    const t = setTimeout(async () => {
      try {
        const page = await props.pdf.getPage(props.num);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1, rotation: (page.rotate + props.rotation) % 360 });
        const vp = page.getViewport({ scale: (props.width / base.width) * 1.5, rotation: (page.rotate + props.rotation) % 360 });
        const c = document.createElement("canvas");
        c.width = Math.floor(vp.width);
        c.height = Math.floor(vp.height);
        c.style.width = "100%";
        c.style.height = "100%";
        task = page.render({ canvasContext: c.getContext("2d", { alpha: false })!, viewport: vp });
        await task.promise;
        if (!cancelled) holder.current?.replaceChildren(c);
      } catch {
        /* cancelled */
      }
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(t);
      task?.cancel();
    };
  }, [props.pdf, props.num, props.rotation, props.width]);
  return (
    <div
      ref={holder}
      className={`overflow-hidden bg-white ring-offset-2 ring-offset-panel ${props.selected ? "ring-2 ring-accent" : "ring-1 ring-line"} ${props.dark ? "invert hue-rotate-180" : ""}`}
      style={{ width: props.width, height: props.height }}
    />
  );
}

// ------------------------------------------------------------------ outline

interface OutlineNode {
  title: string;
  dest: string | unknown[] | null;
  items: OutlineNode[];
}

function Outline({ pdf, onPick }: { pdf: PDFDocumentProxy; onPick: (p: number) => void }) {
  const [items, setItems] = useState<OutlineNode[] | null>(null);
  useEffect(() => {
    pdf.getOutline().then((o) => setItems((o as unknown as OutlineNode[]) ?? []), () => setItems([]));
  }, [pdf]);
  const jump = async (dest: OutlineNode["dest"]) => {
    try {
      const explicit = typeof dest === "string" ? await pdf.getDestination(dest) : dest;
      if (!explicit || !Array.isArray(explicit)) return;
      const target = explicit[0];
      const index = typeof target === "number" ? target : await pdf.getPageIndex(target as { num: number; gen: number });
      onPick(index + 1);
    } catch {
      /* broken link in the document */
    }
  };
  if (items === null) return <p className="p-4 text-sm text-muted">Loading contents…</p>;
  if (items.length === 0) return <p className="p-4 text-sm text-muted">This document has no table of contents.</p>;
  const render = (nodes: OutlineNode[], depth: number) => (
    <ul>
      {nodes.map((n, i) => (
        <li key={i}>
          <button className="block w-full truncate py-1.5 pr-3 text-left text-sm hover:bg-sunk" style={{ paddingLeft: 12 + depth * 14 }} onClick={() => jump(n.dest)} title={n.title}>
            {n.title}
          </button>
          {n.items?.length > 0 && render(n.items, depth + 1)}
        </li>
      ))}
    </ul>
  );
  return <div className="flex-1 overflow-auto py-2">{render(items, 0)}</div>;
}

// ------------------------------------------------------------------ search

function SearchPanel(props: { pdf: PDFDocumentProxy; query: string; setQuery: (q: string) => void; onPick: (p: number) => void; current: number }) {
  const { pdf } = props;
  const [draft, setDraft] = useState(props.query);
  const [results, setResults] = useState<{ page: number; snippet: string }[]>([]);
  const [status, setStatus] = useState("");
  const cache = useRef(new Map<number, string>());
  const run = useRef(0);

  const search = async (q: string) => {
    props.setQuery(q);
    const id = ++run.current;
    setResults([]);
    const needle = q.trim().toLowerCase();
    if (!needle) return setStatus("");
    const found: { page: number; snippet: string }[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      if (id !== run.current) return;
      let text = cache.current.get(i);
      if (text === undefined) {
        const tc = await (await pdf.getPage(i)).getTextContent();
        text = tc.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? " " : "") : "")).join("");
        cache.current.set(i, text);
      }
      const lower = text.toLowerCase();
      let j = lower.indexOf(needle);
      while (j >= 0 && found.length < 2000) {
        found.push({ page: i, snippet: text.slice(Math.max(0, j - 30), j + needle.length + 40).trim() });
        j = lower.indexOf(needle, j + needle.length);
      }
      if (i % 20 === 0 || i === pdf.numPages) {
        setResults(found.slice());
        setStatus(i < pdf.numPages ? `Searching… page ${i} of ${pdf.numPages}` : "");
      }
    }
  };

  const next = (dir: 1 | -1) => {
    if (!results.length) return;
    const pages = [...new Set(results.map((r) => r.page))];
    const target = dir > 0 ? pages.find((p) => p > props.current) ?? pages[0] : [...pages].reverse().find((p) => p < props.current) ?? pages[pages.length - 1];
    props.onPick(target);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <form
        className="border-b border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void search(draft);
        }}
      >
        <div className="flex gap-1">
          <input autoFocus className="input" placeholder="Find in document" value={draft} onChange={(e) => setDraft(e.target.value)} />
          {draft && (
            <button type="button" className="btn-icon" aria-label="Clear search" onClick={() => (setDraft(""), void search(""))}>
              <X size={15} />
            </button>
          )}
        </div>
        <div className="mt-2 flex items-center justify-between text-xs text-muted">
          <span>{status || (props.query ? `${results.length} match${results.length === 1 ? "" : "es"}` : "Press Enter to search")}</span>
          <span className="flex gap-1">
            <button type="button" className="btn-icon" onClick={() => next(-1)} aria-label="Previous match">
              <ChevronLeft size={15} />
            </button>
            <button type="button" className="btn-icon" onClick={() => next(1)} aria-label="Next match">
              <ChevronRight size={15} />
            </button>
          </span>
        </div>
      </form>
      <ul className="flex-1 overflow-auto">
        {results.slice(0, 500).map((r, i) => (
          <li key={i}>
            <button className="block w-full px-3 py-2 text-left text-sm hover:bg-sunk" onClick={() => props.onPick(r.page)}>
              <span className="block text-xs text-muted">Page {r.page}</span>
              <span className="line-clamp-2">{r.snippet}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------ dialogs

function PasswordPrompt({ retry, onSubmit, name }: { retry: boolean; onSubmit: (p: string) => void; name: string }) {
  const [v, setV] = useState("");
  return (
    <div className="grid h-full place-items-center p-6">
      <form
        className="w-full max-w-sm rounded-card border border-line bg-panel p-5"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(v);
        }}
      >
        <h2 className="text-lg font-semibold">{name} is password-protected</h2>
        <p className="mt-1 text-sm text-muted">{retry ? "That password didn't work. Try again." : "Enter the password to open it. It stays on this computer."}</p>
        <input autoFocus type="password" className="input mt-4" value={v} onChange={(e) => setV(e.target.value)} />
        <button className="btn-primary mt-4 w-full justify-center">Open</button>
      </form>
    </div>
  );
}

function Properties({ pdf, path, onClose }: { pdf: PDFDocumentProxy; path: string; onClose: () => void }) {
  const [rows, setRows] = useState<[string, string][]>([]);
  useEffect(() => {
    (async () => {
      const [{ info, metadata }, size, page1] = await Promise.all([pdf.getMetadata(), fileInfo(path).catch(() => null), pdf.getPage(1)]);
      const i = info as Record<string, string | undefined>;
      const vp = page1.getViewport({ scale: 1 });
      const fmtDate = (d?: string) => {
        if (!d) return "";
        const m = /D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(d);
        return m ? `${m[1]}-${m[2] ?? "01"}-${m[3] ?? "01"}${m[4] ? ` ${m[4]}:${m[5] ?? "00"}` : ""}` : d;
      };
      setRows([
        ["File", path],
        ["Size", size ? formatBytes(size.size) : ""],
        ["Pages", String(pdf.numPages)],
        ["Page size", `${(vp.width / 72 * 25.4).toFixed(0)} × ${(vp.height / 72 * 25.4).toFixed(0)} mm (${vp.width.toFixed(0)} × ${vp.height.toFixed(0)} pt)`],
        ["Title", metadata?.get("dc:title") ?? i.Title ?? ""],
        ["Author", i.Author ?? ""],
        ["Subject", i.Subject ?? ""],
        ["Keywords", i.Keywords ?? ""],
        ["Created with", i.Creator ?? ""],
        ["PDF producer", i.Producer ?? ""],
        ["Created", fmtDate(i.CreationDate)],
        ["Modified", fmtDate(i.ModDate)],
        ["PDF version", i.PDFFormatVersion ?? ""],
        ["Encrypted", (i as { IsEncrypted?: unknown }).IsEncrypted ? "Yes" : "No"],
      ]);
    })().catch(() => setRows([["Error", "Couldn't read the document properties."]]));
  }, [pdf, path]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-6" onClick={onClose}>
      <div className="w-full max-w-lg rounded-card border border-line bg-panel p-5 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Document properties">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Document properties</h2>
          <button className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-1.5 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd className="break-all">{v || "—"}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
