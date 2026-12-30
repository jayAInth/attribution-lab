import { Engine, FileProblem } from "./engine";

export type Call =
  | { id: number; do: "open"; bytes: ArrayBuffer; zone: string; monthFirst: boolean }
  | { id: number; do: "check"; args: Parameters<Engine["check"]> }
  | { id: number; do: "build"; args: Parameters<Engine["build"]> }
  | { id: number; do: "view"; args: Parameters<Engine["view"]> }
  | { id: number; do: "list"; args: Parameters<Engine["list"]> }
  | { id: number; do: "sale"; args: Parameters<Engine["sale"]> };
export type Reply =
  | { id: number; type: "progress"; label: string; done?: number; total?: number }
  | { id: number; type: "done"; value: unknown }
  | { id: number; type: "failed"; message: string };

let engine: Engine;
let current = 0;
const send = (r: Reply) => postMessage(r);

onmessage = ({ data }: MessageEvent<Call>) => {
  current = data.id;
  try {
    let value: unknown;
    if (data.do === "open") {
      engine = new Engine((label, done, total) => send({ id: current, type: "progress", label, done, total }), data.monthFirst);
      value = engine.open(new Uint8Array(data.bytes), data.zone);
    } else if (data.do === "check") value = engine.check(...data.args);
    else if (data.do === "build") value = engine.build(...data.args);
    else if (data.do === "view") value = engine.view(...data.args);
    else if (data.do === "list") value = engine.list(...data.args);
    else value = engine.sale(...data.args);
    send({ id: data.id, type: "done", value });
  } catch (error) {
    const message = error instanceof FileProblem ? error.message : "This file could not be read. Export it again as CSV and try once more.";
    send({ id: data.id, type: "failed", message });
  }
};
