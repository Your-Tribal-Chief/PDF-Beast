import type * as Ops from "./ops";

type OpName = {
  [K in keyof typeof Ops]: (typeof Ops)[K] extends (...a: never[]) => Promise<unknown> ? K : never;
}[keyof typeof Ops];

interface Slot {
  worker: Worker;
  busy: boolean;
}

/** A small pool of Web Workers that run the page engine off the UI thread. */
class Pool {
  private slots: Slot[] = [];
  private queue: (() => void)[] = [];
  private seq = 0;
  private size = 2;

  resize(n: number) {
    this.size = Math.max(1, Math.min(8, n));
  }

  private acquire(): Promise<Slot> {
    const free = this.slots.find((s) => !s.busy);
    if (free) {
      free.busy = true;
      return Promise.resolve(free);
    }
    if (this.slots.length < this.size) {
      const slot: Slot = { worker: new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }), busy: true };
      this.slots.push(slot);
      return Promise.resolve(slot);
    }
    return new Promise((resolve) => this.queue.push(() => resolve(this.acquire())));
  }

  private release(slot: Slot) {
    slot.busy = false;
    // shrink if the user lowered the processing mode
    if (this.slots.length > this.size) {
      slot.worker.terminate();
      this.slots = this.slots.filter((s) => s !== slot);
    }
    this.queue.shift()?.();
  }

  async run<K extends OpName>(op: K, ...args: Parameters<(typeof Ops)[K]>): Promise<Awaited<ReturnType<(typeof Ops)[K]>>> {
    const slot = await this.acquire();
    const id = ++this.seq;
    try {
      return await new Promise<Awaited<ReturnType<(typeof Ops)[K]>>>((resolve, reject) => {
        const onMsg = (e: MessageEvent) => {
          if (e.data?.id !== id) return;
          slot.worker.removeEventListener("message", onMsg);
          slot.worker.removeEventListener("error", onErr);
          if (e.data.ok) resolve(e.data.result);
          else reject(new Error(e.data.error));
        };
        const onErr = (e: ErrorEvent) => {
          slot.worker.removeEventListener("message", onMsg);
          slot.worker.removeEventListener("error", onErr);
          reject(new Error(e.message || "The processing worker crashed."));
        };
        slot.worker.addEventListener("message", onMsg);
        slot.worker.addEventListener("error", onErr);
        slot.worker.postMessage({ id, op, args });
      });
    } finally {
      this.release(slot);
    }
  }
}

export const engine = new Pool();
