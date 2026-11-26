/// <reference lib="webworker" />
import * as ops from "./ops";

type Msg = { id: number; op: keyof typeof ops; args: unknown[] };

function transferables(v: unknown, out: Transferable[] = []): Transferable[] {
  if (v instanceof Uint8Array) out.push(v.buffer);
  else if (Array.isArray(v)) v.forEach((x) => transferables(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => transferables(x, out));
  return out;
}

self.onmessage = async (e: MessageEvent<Msg>) => {
  const { id, op, args } = e.data;
  try {
    const fn = ops[op] as unknown as (...a: unknown[]) => Promise<unknown>;
    if (typeof fn !== "function") throw new Error(`Unknown operation ${String(op)}`);
    const result = await fn(...args);
    (self as unknown as Worker).postMessage({ id, ok: true, result }, transferables(result));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    (self as unknown as Worker).postMessage({ id, ok: false, error: message });
  }
};
