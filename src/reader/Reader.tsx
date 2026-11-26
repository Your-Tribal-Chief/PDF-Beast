import { FileText, FolderOpen, X } from "lucide-react";
import { Viewer } from "./Viewer";
import { fileName } from "../lib/tauri";

export interface Tab {
  path: string;
  name: string;
}

export function Reader(props: {
  tabs: Tab[];
  active: string | null;
  onActivate: (path: string) => void;
  onClose: (path: string) => void;
  onOpen: () => void;
}) {
  const { tabs, active } = props;
  const current = tabs.find((t) => t.path === active) ?? tabs[0];

  if (!current) {
    return (
      <div className="grid h-full place-items-center p-8">
        <div className="max-w-sm text-center">
          <FileText size={40} strokeWidth={1.25} className="mx-auto text-muted" />
          <h1 className="mt-4 text-xl font-semibold">No document open</h1>
          <p className="mt-2 text-muted">Open a PDF or drop one anywhere in this window.</p>
          <button className="btn-primary mx-auto mt-5" onClick={props.onOpen}>
            <FolderOpen size={16} /> Open PDF
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div role="tablist" className="flex h-10 shrink-0 items-end gap-px overflow-x-auto border-b border-line bg-bg px-2">
        {tabs.map((t) => {
          const on = t.path === current.path;
          return (
            <div
              key={t.path}
              role="tab"
              aria-selected={on}
              className={`group flex h-8 max-w-[15rem] items-center gap-2 rounded-t-md border border-b-0 px-3 text-sm ${
                on ? "border-line bg-panel" : "border-transparent text-muted hover:bg-panel/60"
              }`}
            >
              <button className="min-w-0 truncate" title={t.path} onClick={() => props.onActivate(t.path)} onAuxClick={(e) => e.button === 1 && props.onClose(t.path)}>
                {t.name || fileName(t.path)}
              </button>
              <button className="rounded p-0.5 opacity-60 hover:bg-sunk hover:opacity-100" aria-label={`Close ${t.name}`} onClick={() => props.onClose(t.path)}>
                <X size={13} />
              </button>
            </div>
          );
        })}
        <button className="mb-1 ml-1 rounded p-1.5 text-muted hover:bg-panel" title="Open PDF (Ctrl+O)" aria-label="Open PDF" onClick={props.onOpen}>
          <FolderOpen size={15} />
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <Viewer key={current.path} path={current.path} name={current.name} />
      </div>
    </div>
  );
}
