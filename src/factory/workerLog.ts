// What a worker did, kept as it happens. Each worker's output is a stream of JSON lines written straight to
// `.run-logs/<slug>/workers/<station>-<label>-a<attempt>[-<k>].jsonl`, so one that is stopped at its time limit still leaves
// everything it ran and said. `dispatch` reads the answer from the same file, and a fault tells what the worker did last.

import fs from "node:fs";
import path from "node:path";
import { runDir } from "./lib";

type Block = { type?: string; id?: string; name?: string; input?: Record<string, unknown>; text?: string; tool_use_id?: string };
type Line = Record<string, unknown> & { type?: string; message?: { model?: string; content?: Block[] | string } };

export type WorkerLog = {
  /** The final answer line (`type: "result"`), or null when the worker never got that far. */
  result: Record<string, unknown> | null;
  session: string | null;
  model: string | null;
  /** The last tool the worker used: what, when, and whether it had come back. */
  last: { what: string; at: string | null; finished: boolean } | null;
  /** The last thing it said. */
  said: string | null;
};

export const workersDir = (slug: string): string => path.join(runDir(slug), "workers");

/** A file of its own for one worker run: an earlier run's output is never written over. */
export function workerLogFile(slug: string, station: string, label: string, attempt: number): string {
  const dir = workersDir(slug);
  fs.mkdirSync(dir, { recursive: true });
  const name = `${station}-${label}-a${attempt}`;
  for (let k = 1; ; k++) {
    const file = path.join(dir, `${name}${k === 1 ? "" : `-${k}`}.jsonl`);
    if (!fs.existsSync(file)) return file;
  }
}

/** The tool call as a person would name it: the command, or the tool and the file it was given. */
function nameOf(b: Block): string {
  const input = b.input ?? {};
  for (const k of ["command", "file_path", "path", "pattern"]) {
    const v = input[k];
    if (typeof v === "string" && v !== "") return k === "command" ? v : `${b.name ?? "tool"} ${v}`;
  }
  return b.name ?? "tool";
}

/** Reads what there is: a half-written last line (the worker was killed) is skipped. */
export function readWorkerLog(file: string): WorkerLog {
  const out: WorkerLog = { result: null, session: null, model: null, last: null, said: null };
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return out;
  }
  let lastId: string | undefined;
  for (const raw of text.split("\n")) {
    if (raw.trim() === "") continue;
    let l: Line;
    try {
      l = JSON.parse(raw) as Line;
    } catch {
      continue;
    }
    if (l === null || typeof l !== "object") continue;
    if (typeof l.session_id === "string") out.session = l.session_id;
    if (l.type === "result") out.result = l;
    const content = Array.isArray(l.message?.content) ? l.message.content : [];
    if (l.type === "assistant") {
      out.model = l.message?.model ?? out.model;
      for (const b of content) {
        if (b.type === "text" && typeof b.text === "string" && b.text.trim() !== "") out.said = b.text.trim();
        if (b.type !== "tool_use" || b.name === "StructuredOutput") continue;
        lastId = b.id;
        out.last = { what: nameOf(b), at: typeof l.timestamp === "string" ? l.timestamp : null, finished: false };
      }
    }
    if (l.type === "user" && out.last !== null && content.some((b) => b.type === "tool_result" && b.tool_use_id === lastId)) out.last.finished = true;
  }
  return out;
}

/** What is known about a worker that gave no usable answer: facts only, no guess at the cause. */
export function lastActs(log: WorkerLog, file: string): string[] {
  return [
    log.last === null ? "It used no tool, or nothing was recorded." : `The last thing it ran${log.last.at === null ? "" : ` (started ${log.last.at})`}, ${log.last.finished ? "which had finished" : "which had not finished"}: ${log.last.what}`,
    ...(log.said === null ? [] : [`The last thing it said: ${log.said}`]),
    `Its full output: ${file}`,
  ];
}
