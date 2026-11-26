import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Clock,
  FolderOpen,
  Home as HomeIcon,
  LayoutGrid,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { Reader, type Tab } from "./reader/Reader";
import { ToolRunner } from "./tools/ToolRunner";
import { CATEGORIES, TOOLS, toolById, type Category, type ToolDef } from "./tools/registry";
import { ext, fileInfo, fileName, isTauri, launchFiles, pickFiles, pickFolder, revealInFolder, systemInfo, type SystemInfo } from "./lib/tauri";
import { getCpuCount, parallelFilesFor, setCpuCount, settings, threadsFor, type ProcessingMode, type Theme } from "./store/settings";
import { history, recent, removeRecent, session } from "./store/recent";
import { dispatchDrop, setDropFallback } from "./components/drop";
import { engine } from "./engine/client";

type View =
  | { kind: "home" }
  | { kind: "reader" }
  | { kind: "tools"; category?: Category }
  | { kind: "tool"; id: string; files?: string[] }
  | { kind: "recent" }
  | { kind: "settings" };

export default function App() {
  const cfg = settings.use();
  const [view, setView] = useState<View>({ kind: "home" });
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [sys, setSys] = useState<SystemInfo | null>(null);

  // ---------------------------------------------------------------- theme
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => document.documentElement.classList.toggle("dark", cfg.theme === "dark" || (cfg.theme === "system" && mq.matches));
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [cfg.theme]);

  useEffect(() => engine.resize(parallelFilesFor(cfg)), [cfg.mode, cfg.customThreads]);

  // ---------------------------------------------------------------- documents
  const openPdfs = useCallback((paths: string[]) => {
    const pdfs = paths.filter((p) => ext(p) === "pdf");
    if (!pdfs.length) return;
    setTabs((cur) => {
      const have = new Set(cur.map((t) => t.path));
      return [...cur, ...pdfs.filter((p) => !have.has(p)).map((p) => ({ path: p, name: fileName(p) }))];
    });
    setActive(pdfs[pdfs.length - 1]);
    setView({ kind: "reader" });
  }, []);
  const openDialog = useCallback(async () => openPdfs(await pickFiles("pdf", true)), [openPdfs]);
  const closeTab = (path: string) => {
    setTabs((cur) => {
      const i = cur.findIndex((t) => t.path === path);
      const next = cur.filter((t) => t.path !== path);
      if (active === path) setActive(next[Math.min(i, next.length - 1)]?.path ?? null);
      return next;
    });
  };

  // persist session
  useEffect(() => session.set({ tabs: tabs.map((t) => t.path), active }), [tabs, active]);

  // startup: system info, files passed on the command line, previous session
  useEffect(() => {
    if (!isTauri()) return;
    systemInfo().then((s) => (setSys(s), setCpuCount(s.cpus)), () => {});
    (async () => {
      const fromArgs = await launchFiles().catch(() => [] as string[]);
      const prev = settings.get().restoreSession ? session.get() : { tabs: [], active: null };
      const restorable: string[] = [];
      for (const p of prev.tabs) if ((await fileInfo(p).catch(() => null))?.exists) restorable.push(p);
      if (restorable.length || fromArgs.length) {
        setTabs([...restorable, ...fromArgs.filter((p) => !restorable.includes(p))].map((p) => ({ path: p, name: fileName(p) })));
        setActive(fromArgs[fromArgs.length - 1] ?? (prev.active && restorable.includes(prev.active) ? prev.active : restorable[0]));
        if (fromArgs.length) setView({ kind: "reader" });
      }
    })();
  }, []);

  // ---------------------------------------------------------------- drag and drop
  useEffect(() => {
    setDropFallback((paths) => {
      const pdfs = paths.filter((p) => ext(p) === "pdf");
      if (pdfs.length) return openPdfs(pdfs);
      const images = paths.filter((p) => toolById("images-to-pdf")!.accept === "image" && ["jpg", "jpeg", "png", "bmp", "tif", "tiff", "gif", "webp"].includes(ext(p)));
      if (images.length) setView({ kind: "tool", id: "images-to-pdf", files: images });
    });
    if (!isTauri()) return;
    let un: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent((e) => {
        const t = e.payload.type;
        if (t === "enter" || t === "over") setDragging(true);
        else if (t === "leave") setDragging(false);
        else if (t === "drop") {
          setDragging(false);
          dispatchDrop(e.payload.paths);
        }
      })
      .then((f) => (un = f), () => {});
    return () => un?.();
  }, [openPdfs]);

  // ---------------------------------------------------------------- shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "o") (e.preventDefault(), void openDialog());
      else if (mod && e.key.toLowerCase() === "w" && view.kind === "reader" && active) (e.preventDefault(), closeTab(active));
      else if (mod && e.key === "," ) (e.preventDefault(), setView({ kind: "settings" }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const nav: { id: string; label: string; icon: typeof HomeIcon; view: View; on: boolean }[] = [
    { id: "home", label: "Home", icon: HomeIcon, view: { kind: "home" }, on: view.kind === "home" },
    { id: "reader", label: "Reader", icon: BookOpen, view: { kind: "reader" }, on: view.kind === "reader" },
    { id: "tools", label: "All tools", icon: LayoutGrid, view: { kind: "tools" }, on: view.kind === "tools" && !view.category },
  ];

  return (
    <div className="flex h-screen bg-bg text-ink">
      <nav className="flex w-56 shrink-0 flex-col border-r border-line bg-panel" aria-label="Main">
        <div className="flex items-center gap-2.5 px-4 pb-4 pt-5">
          <img src="/icon.svg" alt="" className="h-8 w-8" />
          <span className="text-[17px] font-semibold tracking-tight">PDF Beast</span>
        </div>
        <div className="flex flex-col gap-0.5 px-2">
          {nav.map((n) => (
            <NavItem key={n.id} label={n.label} icon={n.icon} on={n.on} onClick={() => setView(n.view)} badge={n.id === "reader" && tabs.length ? tabs.length : undefined} />
          ))}
        </div>
        <p className="mt-5 px-4 pb-1 text-xs font-medium text-muted">Tools</p>
        <div className="flex flex-col gap-0.5 px-2">
          {CATEGORIES.map((c) => (
            <NavItem
              key={c.id}
              label={c.name}
              on={(view.kind === "tools" && view.category === c.id) || (view.kind === "tool" && toolById(view.id)?.category === c.id)}
              onClick={() => setView({ kind: "tools", category: c.id })}
            />
          ))}
        </div>
        <div className="mt-auto flex flex-col gap-0.5 px-2 pb-3">
          <NavItem label="Recent" icon={Clock} on={view.kind === "recent"} onClick={() => setView({ kind: "recent" })} />
          <NavItem label="Settings" icon={SettingsIcon} on={view.kind === "settings"} onClick={() => setView({ kind: "settings" })} />
          <div className="mt-2 flex items-center gap-2 px-3 text-xs text-muted" title="PDF Beast never uploads your files. All processing happens on this computer.">
            <WifiOff size={13} /> Works offline
          </div>
        </div>
      </nav>

      <main className="min-w-0 flex-1 overflow-auto">
        {view.kind === "home" && <Home onOpen={openDialog} onTool={(id) => setView({ kind: "tool", id })} onOpenPdf={(p) => openPdfs([p])} onAll={() => setView({ kind: "tools" })} />}
        {view.kind === "reader" && (
          <Reader tabs={tabs} active={active} onActivate={setActive} onClose={closeTab} onOpen={openDialog} />
        )}
        {view.kind === "tools" && <ToolsView category={view.category} onTool={(id) => setView({ kind: "tool", id })} />}
        {view.kind === "tool" && toolById(view.id) && (
          <ToolRunner key={view.id + (view.files?.join("|") ?? "")} tool={toolById(view.id)!} initialFiles={view.files} onOpenPdf={(p) => openPdfs([p])} />
        )}
        {view.kind === "recent" && <RecentView onOpenPdf={(p) => openPdfs([p])} />}
        {view.kind === "settings" && <SettingsView sys={sys} />}
      </main>

      {dragging && (
        <div className="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-2xl border-2 border-dashed border-accent bg-accent/10">
          <p className="rounded-lg bg-panel px-4 py-2 font-medium shadow">Drop to {view.kind === "tool" ? "add to this tool" : "open"}</p>
        </div>
      )}
    </div>
  );
}

function NavItem(props: { label: string; icon?: typeof HomeIcon; on: boolean; onClick: () => void; badge?: number }) {
  const Icon = props.icon;
  return (
    <button
      onClick={props.onClick}
      aria-current={props.on ? "page" : undefined}
      className={`flex h-9 items-center gap-3 rounded-md px-3 text-left text-[14px] ${props.on ? "bg-accent/12 font-medium text-accent" : "text-ink/80 hover:bg-sunk"}`}
    >
      {Icon ? <Icon size={17} strokeWidth={1.75} /> : <span className="w-[17px]" />}
      <span className="flex-1">{props.label}</span>
      {props.badge !== undefined && <span className="rounded-full bg-sunk px-1.5 text-xs tabular-nums text-muted">{props.badge}</span>}
    </button>
  );
}

// ------------------------------------------------------------------ home

function Home(props: { onOpen: () => void; onTool: (id: string) => void; onOpenPdf: (p: string) => void; onAll: () => void }) {
  const cfg = settings.use();
  const { files } = recent.use();
  const favs = cfg.favorites.map(toolById).filter(Boolean) as ToolDef[];
  return (
    <div className="mx-auto max-w-5xl px-8 py-10">
      <button
        onClick={props.onOpen}
        className="group flex w-full items-center gap-6 rounded-2xl border border-dashed border-line bg-panel px-8 py-10 text-left hover:border-accent"
      >
        <div className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-accent text-accent-ink">
          <FolderOpen size={28} />
        </div>
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Open a PDF</h1>
          <p className="mt-1 text-muted">Click to choose a file, or drop PDFs anywhere in this window. Ctrl+O works too.</p>
        </div>
      </button>
      <p className="mt-3 flex items-center gap-2 text-sm text-muted">
        <ShieldCheck size={15} className="text-ok" /> Everything runs on this computer. No account, no uploads, no ads.
      </p>

      <section className="mt-10">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">Your tools</h2>
          <button className="link" onClick={props.onAll}>
            See all {TOOLS.length} tools
          </button>
        </div>
        {favs.length === 0 ? (
          <p className="text-muted">Star tools to pin them here.</p>
        ) : (
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {favs.map((t) => (
              <ToolTile key={t.id} tool={t} onClick={() => props.onTool(t.id)} compact />
            ))}
          </div>
        )}
      </section>

      <section className="mt-10">
        <h2 className="mb-3 text-lg font-semibold">Recent documents</h2>
        {files.length === 0 ? (
          <p className="text-muted">Documents you open will show up here.</p>
        ) : (
          <ul className="divide-y divide-line rounded-card border border-line bg-panel">
            {files.slice(0, 8).map((f) => (
              <li key={f.path}>
                <button className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-sunk/60" onClick={() => props.onOpenPdf(f.path)} title={f.path}>
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <span className="shrink-0 text-sm text-muted">{timeAgo(f.openedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function timeAgo(t: number) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
}

function ToolTile({ tool, onClick, compact }: { tool: ToolDef; onClick: () => void; compact?: boolean }) {
  const Icon = tool.icon;
  return (
    <button onClick={onClick} className="flex items-start gap-3 rounded-card p-3 text-left hover:bg-panel focus-visible:bg-panel">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
        <Icon size={18} strokeWidth={1.75} />
      </span>
      <span className="min-w-0">
        <span className="block font-medium">{tool.name}</span>
        {!compact && <span className="mt-0.5 block text-sm text-muted">{tool.description}</span>}
      </span>
    </button>
  );
}

// ------------------------------------------------------------------ tools

function ToolsView({ category, onTool }: { category?: Category; onTool: (id: string) => void }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const list = useMemo(
    () => TOOLS.filter((t) => (!category || t.category === category) && (!needle || `${t.name} ${t.description}`.toLowerCase().includes(needle))),
    [category, needle],
  );
  const cats = CATEGORIES.filter((c) => !category || c.id === category);
  return (
    <div className="mx-auto max-w-5xl px-8 py-10">
      <div className="flex items-center justify-between gap-6">
        <h1 className="text-2xl font-semibold tracking-tight">{category ? CATEGORIES.find((c) => c.id === category)!.name : "All tools"}</h1>
        <label className="relative w-72">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input autoFocus className="input pl-9" placeholder="Find a tool" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      {list.length === 0 && <p className="mt-8 text-muted">No tool matches “{q}”.</p>}
      {cats.map((c) => {
        const tools = list.filter((t) => t.category === c.id);
        if (!tools.length) return null;
        return (
          <section key={c.id} className="mt-8">
            {!category && (
              <h2 className="mb-1 text-lg font-semibold">
                {c.name} <span className="ml-2 text-sm font-normal text-muted">{c.blurb}</span>
              </h2>
            )}
            <div className="grid grid-cols-1 gap-1 md:grid-cols-2">
              {tools.map((t) => (
                <ToolTile key={t.id} tool={t} onClick={() => onTool(t.id)} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ recent

function RecentView({ onOpenPdf }: { onOpenPdf: (p: string) => void }) {
  const { files } = recent.use();
  const { entries } = history.use();
  return (
    <div className="mx-auto max-w-4xl px-8 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Recent</h1>
      <section className="mt-6">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="font-semibold">Documents</h2>
          {files.length > 0 && (
            <button className="link" onClick={() => recent.set({ files: [] })}>
              Clear list
            </button>
          )}
        </div>
        {files.length === 0 ? (
          <p className="text-muted">Nothing opened yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-card border border-line bg-panel">
            {files.map((f) => (
              <li key={f.path} className="flex items-center gap-3 px-4 py-2">
                <button className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => onOpenPdf(f.path)} title={f.path}>
                  {f.name}
                </button>
                <span className="text-sm text-muted">{timeAgo(f.openedAt)}</span>
                <button className="btn-icon" aria-label={`Remove ${f.name} from the list`} onClick={() => removeRecent(f.path)}>
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="mt-8">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="font-semibold">Processing history</h2>
          {entries.length > 0 && (
            <button className="link" onClick={() => history.set({ entries: [] })}>
              <Trash2 size={13} /> Clear history
            </button>
          )}
        </div>
        <p className="mb-2 text-sm text-muted">Kept only on this computer.</p>
        {entries.length === 0 ? (
          <p className="text-muted">No tools run yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-card border border-line bg-panel text-sm">
            {entries.slice(0, 100).map((e, i) => (
              <li key={i} className="px-4 py-2">
                <div className="flex gap-3">
                  <span className={e.ok ? "text-ok" : "text-danger"}>{e.ok ? "Done" : "Failed"}</span>
                  <span className="font-medium">{toolById(e.tool)?.name ?? e.tool}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{e.inputs.map(fileName).join(", ")}</span>
                  <span className="text-muted">{timeAgo(e.at)}</span>
                </div>
                {e.note && <p className="mt-0.5 text-muted">{e.note}</p>}
                {e.outputs[0] && (
                  <button className="link mt-0.5" onClick={() => revealInFolder(e.outputs[0])}>
                    Show result in folder
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ settings

function SettingsView({ sys }: { sys: SystemInfo | null }) {
  const cfg = settings.use();
  const set = (patch: Partial<typeof cfg>) => settings.set((s) => ({ ...s, ...patch }));
  const modes: { id: ProcessingMode; label: string; help: string }[] = [
    { id: "eco", label: "Eco", help: "Uses fewer CPU cores. Best while you're doing other work." },
    { id: "balanced", label: "Balanced", help: "Recommended. Good speed without taking over the computer." },
    { id: "performance", label: "Performance", help: "Uses almost every core for the fastest results." },
    { id: "custom", label: "Custom", help: "Choose the number of threads yourself." },
  ];
  return (
    <div className="mx-auto max-w-3xl px-8 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>

      <Section title="Appearance">
        <div className="flex gap-2">
          {(["system", "light", "dark"] as Theme[]).map((t) => (
            <button key={t} className={cfg.theme === t ? "btn-primary" : "btn"} onClick={() => set({ theme: t })}>
              {t === "system" ? "Match system" : t === "light" ? "Light" : "Dark"}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Processing" note={`This computer has ${getCpuCount()} CPU thread${getCpuCount() === 1 ? "" : "s"}. All work happens locally.`}>
        <div className="grid gap-2">
          {modes.map((m) => (
            <label key={m.id} className={`flex cursor-pointer items-start gap-3 rounded-card border p-3 ${cfg.mode === m.id ? "border-accent bg-accent/5" : "border-line"}`}>
              <input type="radio" name="mode" className="mt-1 accent-[rgb(var(--accent))]" checked={cfg.mode === m.id} onChange={() => set({ mode: m.id })} />
              <span>
                <span className="font-medium">{m.label}</span>
                <span className="block text-sm text-muted">{m.help}</span>
              </span>
            </label>
          ))}
        </div>
        {cfg.mode === "custom" && (
          <label className="mt-3 flex items-center gap-3">
            Threads
            <input
              type="number"
              className="input w-24"
              min={1}
              max={getCpuCount()}
              value={cfg.customThreads}
              onChange={(e) => set({ customThreads: Math.max(1, Math.min(getCpuCount(), Number(e.target.value) || 1)) })}
            />
          </label>
        )}
        <p className="mt-3 text-sm text-muted">
          Right now: {threadsFor(cfg)} thread{threadsFor(cfg) === 1 ? "" : "s"} for image work, {parallelFilesFor(cfg)} file{parallelFilesFor(cfg) === 1 ? "" : "s"} at a time in batches.
        </p>
      </Section>

      <Section title="Saving">
        <p className="mb-2">{cfg.outputDir ? <>New files go to <span className="font-medium">{cfg.outputDir}</span>.</> : "New files are saved next to the original."}</p>
        <div className="flex gap-2">
          <button
            className="btn"
            onClick={async () => {
              const d = await pickFolder();
              if (d) set({ outputDir: d });
            }}
          >
            Choose a folder
          </button>
          {cfg.outputDir && (
            <button className="btn-ghost" onClick={() => set({ outputDir: "" })}>
              Save next to originals
            </button>
          )}
        </div>
        <p className="mt-2 text-sm text-muted">Originals are never overwritten. If a name is taken, PDF Beast adds (2), (3) and so on.</p>
      </Section>

      <Section title="Reader">
        <Toggle label="Reopen the documents I had open last time" checked={cfg.restoreSession} onChange={(v) => set({ restoreSession: v })} />
        <Toggle label="Remember the page I was on in each document" checked={cfg.rememberPosition} onChange={(v) => set({ rememberPosition: v })} />
        <Toggle label="Show pages in dark colours" checked={cfg.readerDarkPages} onChange={(v) => set({ readerDarkPages: v })} />
      </Section>

      <Section title="Privacy">
        <p>PDF Beast makes no network requests. It has no telemetry, no accounts and no ads. Recent files and history are stored only on this computer.</p>
        <button
          className="btn mt-3"
          onClick={() => {
            recent.set({ files: [] });
            history.set({ entries: [] });
            session.set({ tabs: [], active: null });
          }}
        >
          Clear recent files and history
        </button>
      </Section>

      <Section title="About">
        <p>
          PDF Beast {sys?.version ?? ""} {sys ? `· ${sys.os} ${sys.arch}` : ""}
        </p>
        <p className="mt-1 text-sm text-muted">Free and open source under the MIT License. Built with Tauri, pdf.js, pdf-lib and lopdf.</p>
      </Section>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="mt-8 border-t border-line pt-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      {note && <p className="mb-3 mt-1 text-sm text-muted">{note}</p>}
      <div className={note ? "" : "mt-3"}>{children}</div>
    </section>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 py-1.5">
      <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--accent))]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

