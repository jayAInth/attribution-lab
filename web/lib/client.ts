import type { Call, Reply } from "./worker";

type Without<T> = T extends unknown ? Omit<T, "id"> : never;
export type Busy = { label: string; done?: number; total?: number };
export class Stopped extends Error {}

/** One worker with one file in it. `onBusy` gets the real step it is in, with a count where there is one. */
export class EngineClient {
  onBusy: (busy: Busy | undefined) => void = () => {};
  private worker?: Worker;
  private readonly waiting = new Map<number, { ok: (v: never) => void; no: (e: Error) => void }>();
  private next = 1;

  call<T>(message: Without<Call>, label?: string, transfer: Transferable[] = []): Promise<T> {
    this.worker ??= this.start();
    const id = this.next++;
    if (label) this.onBusy({ label });
    return new Promise<T>((ok, no) => {
      this.waiting.set(id, { ok, no });
      this.worker!.postMessage({ ...message, id }, transfer);
    });
  }

  /** Ends the worker. The file in it is gone. */
  stop() {
    this.worker?.terminate();
    this.worker = undefined;
    const all = [...this.waiting.values()];
    this.waiting.clear();
    for (const w of all) w.no(new Stopped());
    this.onBusy(undefined);
  }

  private start(): Worker {
    const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    w.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (data.type === "progress") return this.onBusy({ label: data.label, done: data.done, total: data.total });
      const p = this.waiting.get(data.id);
      this.waiting.delete(data.id);
      if (!this.waiting.size) this.onBusy(undefined);
      if (data.type === "done") p?.ok(data.value as never);
      else p?.no(new Error(data.message));
    };
    w.onerror = () => {
      const all = [...this.waiting.values()];
      this.waiting.clear();
      this.stop();
      for (const p of all) p.no(new Error("This browser could not finish the calculation. Try a smaller file."));
    };
    return w;
  }
}
