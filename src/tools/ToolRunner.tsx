import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, FolderOpen, Loader2, Plus, RotateCcw, Square, Star, X, XCircle } from "lucide-react";
import {
  accepts,
  defaultValues,
  type Field,
  type InputFile,
  type RunResult,
  type ToolDef,
  type Values,
} from "./registry";
import { errorText, fileName, pickFiles, pickFolder, revealInFolder, dirName, ext } from "../lib/tauri";
import { parallelFilesFor, settings } from "../store/settings";
import { addHistory } from "../store/recent";
import { engine } from "../engine/client";
import { useDropTarget } from "../components/drop";

type Status = "queued" | "running" | "done" | "failed" | "cancelled";
interface Job {
  id: number;
  files: InputFile[];
  status: Status;
  progress: number;
  note: string;
  result?: RunResult;
  error?: string;
}

let jobSeq = 0;

export function ToolRunner({ tool, onOpenPdf, initialFiles }: { tool: ToolDef; onOpenPdf: (path: string) => void; initialFiles?: string[] }) {
  const cfg = settings.use();
  const [files, setFiles] = useState<InputFile[]>([]);
  const [values, setValues] = useState<Values>(() => defaultValues(tool));
  const [outDir, setOutDir] = useState<string>(cfg.outputDir);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [running, setRunning] = useState(false);
  const cancelRef = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setFiles([]);
    setValues(defaultValues(tool));
    setJobs([]);
    setNotice(null);
  }, [tool.id]);

  const addPaths = (paths: string[]) => {
    const ok = paths.filter((p) => accepts(tool, p));
    const skipped = paths.length - ok.length;
    setNotice(skipped ? `Skipped ${skipped} file${skipped > 1 ? "s" : ""} this tool can't use.` : null);
    setFiles((cur) => {
      const have = new Set(cur.map((f) => f.path));
      return [...cur, ...ok.filter((p) => !have.has(p)).map((p) => ({ path: p, name: fileName(p) }))];
    });
  };
  useDropTarget(addPaths);
  useEffect(() => {
    if (initialFiles?.length) addPaths(initialFiles);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const add = async () => addPaths(await pickFiles(tool.accept, true));
  const move = (i: number, d: -1 | 1) =>
    setFiles((cur) => {
      const next = [...cur];
      const j = i + d;
      if (j < 0 || j >= next.length) return cur;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const fav = cfg.favorites.includes(tool.id);
  const toggleFav = () =>
    settings.set((s) => ({ ...s, favorites: fav ? s.favorites.filter((x) => x !== tool.id) : [...s.favorites, tool.id] }));

  const visibleFields = tool.fields.filter((f) => !tool.visible?.[f.key] || tool.visible[f.key](values));
  const canRun = files.length >= tool.minFiles && !running;

  const update = (id: number, patch: Partial<Job>) => setJobs((js) => js.map((j) => (j.id === id ? { ...j, ...patch } : j)));

  async function runJobs(list: Job[]) {
    cancelRef.current = false;
    setRunning(true);
    const width = parallelFilesFor(cfg);
    engine.resize(width);
    const queue = [...list];
    const worker = async () => {
      while (queue.length) {
        const job = queue.shift()!;
        if (cancelRef.current) {
          update(job.id, { status: "cancelled", note: "Cancelled" });
          continue;
        }
        update(job.id, { status: "running", progress: 0.02, note: "Starting", error: undefined });
        try {
          const result = await tool.run({
            files: job.files,
            values,
            settings: cfg,
            outDir: (f) => outDir || dirName(f.path),
            progress: (p, note) => update(job.id, { progress: p, note: note ?? "" }),
            cancelled: () => cancelRef.current,
          });
          update(job.id, { status: "done", progress: 1, note: "", result });
          addHistory({ tool: tool.id, inputs: job.files.map((f) => f.path), outputs: result.outputs, at: Date.now(), ok: true, note: result.summary });
        } catch (e) {
          const msg = errorText(e);
          update(job.id, { status: msg === "Cancelled." ? "cancelled" : "failed", error: msg, note: "" });
          addHistory({ tool: tool.id, inputs: job.files.map((f) => f.path), outputs: [], at: Date.now(), ok: false, note: msg });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(width, list.length) }, worker));
    setRunning(false);
  }

  const start = () => {
    const list: Job[] =
      tool.mode === "all"
        ? [{ id: ++jobSeq, files, status: "queued", progress: 0, note: "Waiting" }]
        : files.map((f) => ({ id: ++jobSeq, files: [f], status: "queued" as Status, progress: 0, note: "Waiting" }));
    setJobs(list);
    void runJobs(list);
  };
  const retryFailed = () => {
    const failed = jobs.filter((j) => j.status === "failed" || j.status === "cancelled");
    setJobs((js) => js.map((j) => (failed.includes(j) ? { ...j, status: "queued", progress: 0, note: "Waiting" } : j)));
    void runJobs(failed);
  };

  const counts = useMemo(() => {
    const c = { done: 0, failed: 0, pending: 0 };
    for (const j of jobs) {
      if (j.status === "done") c.done++;
      else if (j.status === "failed" || j.status === "cancelled") c.failed++;
      else c.pending++;
    }
    return c;
  }, [jobs]);
  const overall = jobs.length ? jobs.reduce((a, j) => a + (j.status === "running" ? j.progress : j.status === "queued" ? 0 : 1), 0) / jobs.length : 0;

  const Icon = tool.icon;
  return (
    <div className="mx-auto w-full max-w-4xl px-8 py-8">
      <header className="mb-6 flex items-start gap-4">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-card bg-accent/10 text-accent">
          <Icon size={24} strokeWidth={1.75} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">{tool.name}</h1>
          <p className="mt-1 text-muted">{tool.description}</p>
        </div>
        <button className="btn-ghost" onClick={toggleFav} aria-pressed={fav} title={fav ? "Remove from favourites" : "Add to favourites"}>
          <Star size={18} className={fav ? "fill-mark text-mark" : ""} />
        </button>
      </header>

      <section className="rounded-card border border-line bg-panel">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="font-medium">
            {tool.accept === "pdf" ? "PDF files" : "Images"}
            {files.length > 0 && <span className="ml-2 text-muted">{files.length}</span>}
          </h2>
          <div className="flex gap-2">
            {files.length > 0 && (
              <button className="btn-ghost" onClick={() => setFiles([])} disabled={running}>
                Clear
              </button>
            )}
            <button className="btn" onClick={add} disabled={running}>
              <Plus size={16} /> Add {tool.accept === "pdf" ? "PDFs" : "images"}
            </button>
          </div>
        </div>
        {files.length === 0 ? (
          <button onClick={add} className="block w-full px-4 py-12 text-center text-muted hover:bg-sunk/60">
            Drop {tool.accept === "pdf" ? "PDF files" : "images"} here, or click to choose.
            {tool.minFiles > 1 && <span className="block text-sm">This tool needs at least {tool.minFiles}.</span>}
          </button>
        ) : (
          <ol className="max-h-72 divide-y divide-line overflow-auto">
            {files.map((f, i) => (
              <li key={f.path} className="flex items-center gap-3 px-4 py-2">
                {tool.mode === "all" && <span className="w-6 text-right tabular-nums text-muted">{i + 1}</span>}
                <span className="min-w-0 flex-1 truncate" title={f.path}>
                  {f.name}
                </span>
                {tool.mode === "all" && files.length > 1 && (
                  <>
                    <button className="btn-icon" onClick={() => move(i, -1)} disabled={i === 0 || running} aria-label="Move up">
                      <ArrowUp size={15} />
                    </button>
                    <button className="btn-icon" onClick={() => move(i, 1)} disabled={i === files.length - 1 || running} aria-label="Move down">
                      <ArrowDown size={15} />
                    </button>
                  </>
                )}
                <button className="btn-icon" onClick={() => setFiles(files.filter((x) => x !== f))} disabled={running} aria-label="Remove">
                  <X size={15} />
                </button>
              </li>
            ))}
          </ol>
        )}
        {notice && <p className="border-t border-line px-4 py-2 text-sm text-muted">{notice}</p>}
      </section>

      {visibleFields.length > 0 && (
        <section className="mt-5 grid grid-cols-1 gap-x-6 gap-y-4 rounded-card border border-line bg-panel p-4 sm:grid-cols-2">
          {visibleFields.map((f) => (
            <FieldInput key={f.key} field={f} value={values[f.key]} onChange={(v) => setValues((cur) => ({ ...cur, [f.key]: v }))} />
          ))}
        </section>
      )}

      <section className="mt-5 flex flex-wrap items-center gap-3">
        <button className="btn-primary" onClick={start} disabled={!canRun}>
          {running ? <Loader2 size={16} className="animate-spin" /> : null}
          {running ? "Working…" : tool.mode === "each" && files.length > 1 ? `${tool.name} · ${files.length} files` : tool.name}
        </button>
        {running && (
          <button className="btn" onClick={() => (cancelRef.current = true)}>
            <Square size={14} /> Stop
          </button>
        )}
        {!running && counts.failed > 0 && (
          <button className="btn" onClick={retryFailed}>
            <RotateCcw size={14} /> Retry {counts.failed} failed
          </button>
        )}
        <div className="ml-auto flex items-center gap-2 text-sm text-muted">
          <span className="truncate" title={outDir || "Same folder as each original"}>
            Saves to: {outDir ? fileName(outDir) : "same folder as each original"}
          </span>
          <button
            className="btn-ghost"
            disabled={running}
            onClick={async () => {
              const d = await pickFolder();
              if (d) setOutDir(d);
            }}
          >
            Change
          </button>
          {outDir && (
            <button className="btn-ghost" onClick={() => setOutDir("")} disabled={running}>
              Reset
            </button>
          )}
        </div>
      </section>

      {jobs.length > 0 && (
        <section className="mt-6 rounded-card border border-line bg-panel">
          <div className="border-b border-line px-4 py-3">
            <div className="flex justify-between text-sm">
              <span>
                {counts.done} done{counts.failed ? `, ${counts.failed} failed` : ""}
                {counts.pending ? `, ${counts.pending} to go` : ""}
              </span>
              <span className="tabular-nums text-muted">{Math.round(overall * 100)}%</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunk">
              <div className="h-full bg-accent transition-[width]" style={{ width: `${overall * 100}%` }} />
            </div>
          </div>
          <ul className="max-h-[28rem] divide-y divide-line overflow-auto">
            {jobs.map((j) => (
              <li key={j.id} className="px-4 py-3">
                <div className="flex items-center gap-3">
                  {j.status === "done" ? (
                    <CheckCircle2 size={18} className="text-ok" />
                  ) : j.status === "failed" ? (
                    <XCircle size={18} className="text-danger" />
                  ) : j.status === "running" ? (
                    <Loader2 size={18} className="animate-spin text-accent" />
                  ) : (
                    <span className="h-[18px] w-[18px] rounded-full border border-line" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{j.files.length === 1 ? j.files[0].name : `${j.files.length} files`}</span>
                  <span className="text-sm text-muted">{j.status === "running" ? j.note : j.status === "cancelled" ? "Stopped" : ""}</span>
                </div>
                {j.status === "running" && (
                  <div className="ml-[30px] mt-2 h-1 overflow-hidden rounded-full bg-sunk">
                    <div className="h-full bg-accent transition-[width]" style={{ width: `${j.progress * 100}%` }} />
                  </div>
                )}
                {j.error && j.status === "failed" && <p className="ml-[30px] mt-1 text-sm text-danger">{j.error}</p>}
                {j.result && (
                  <div className="ml-[30px] mt-1 text-sm">
                    {j.result.summary && <p className="text-muted">{j.result.summary}</p>}
                    <div className="mt-1 flex flex-wrap gap-2">
                      <button className="link" onClick={() => revealInFolder(j.result!.outputs[0])}>
                        <FolderOpen size={14} /> Show in folder
                      </button>
                      {j.result.outputs.length === 1 && ext(j.result.outputs[0]) === "pdf" && (
                        <button className="link" onClick={() => onOpenPdf(j.result!.outputs[0])}>
                          Open {fileName(j.result.outputs[0])}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function FieldInput({ field, value, onChange }: { field: Field; value: unknown; onChange: (v: string | number | boolean) => void }) {
  const id = `f-${field.key}`;
  const label = (
    <label htmlFor={id} className="mb-1 block text-sm font-medium">
      {field.label}
    </label>
  );
  const help = "help" in field && field.help ? <p className="mt-1 text-xs text-muted">{field.help}</p> : null;
  switch (field.kind) {
    case "text":
      return (
        <div>
          {label}
          <input id={id} className="input" value={String(value ?? "")} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />
          {help}
        </div>
      );
    case "number":
      return (
        <div>
          {label}
          <input
            id={id}
            className="input tabular-nums"
            type="number"
            min={field.min}
            max={field.max}
            step={field.step ?? 1}
            value={Number(value ?? 0)}
            onChange={(e) => onChange(e.target.value === "" ? field.min : Math.min(field.max, Math.max(field.min, Number(e.target.value))))}
          />
          {help}
        </div>
      );
    case "select":
      return (
        <div className="sm:col-span-2">
          {label}
          <select id={id} className="input" value={String(value)} onChange={(e) => onChange(e.target.value)}>
            {field.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {help}
        </div>
      );
    case "color":
      return (
        <div>
          {label}
          <div className="flex items-center gap-2">
            <input id={id} type="color" className="h-9 w-12 cursor-pointer rounded border border-line bg-panel" value={String(value)} onChange={(e) => onChange(e.target.value)} />
            <span className="font-medium tabular-nums text-muted">{String(value)}</span>
          </div>
        </div>
      );
    case "checkbox":
      return (
        <label className="flex items-center gap-2 sm:col-span-2">
          <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--accent))]" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
          <span>{field.label}</span>
        </label>
      );
    case "file":
      return (
        <div className="sm:col-span-2">
          {label}
          <div className="flex items-center gap-2">
            <button
              className="btn"
              onClick={async () => {
                const [p] = await pickFiles("pdf", false);
                if (p) onChange(p);
              }}
            >
              Choose PDF
            </button>
            <span className="truncate text-muted">{value ? fileName(String(value)) : "Nothing chosen"}</span>
          </div>
          {help}
        </div>
      );
  }
}
