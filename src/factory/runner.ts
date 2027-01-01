// The one runner of workers for the conveyor's chained commands (`step`, `design`): runs a command in-process, turns a
// REFUSED after a worker has run into a stop, and runs one dispatched worker and reads its report.

import fs from "node:fs";
import path from "node:path";
import { cmdDispatch } from "./dispatch";
import { capture, readJson, runDir, type Finish } from "./lib";

export type Report = { status?: string; summary?: string; findings?: { file: string; line: number; severity: string; summary: string }[] };
export type Ran = { ok: boolean; reason: string; lines: string[] };

/** What a failed review or blocked worker hands on: its summary, then each finding, all in full (`FAIL` lines are what a pull request body keeps). */
export function findingLines(r: Report | null): string[] {
  if (r === null) return ["(the review report could not be read)"];
  return [r.summary ?? "", ...(r.findings ?? []).map((f) => `FAIL ${f.severity} ${f.file}:${f.line} ${f.summary}`)];
}

export type Runner = {
  /** Runs one conveyor command in-process. A FAIL comes back for the caller to judge; a REFUSED is a pre-flight refusal
   *  until a worker has run, and a stop after that (`refused-<reason>`). */
  run: (fn: (a: string[]) => string, a: string[]) => Ran;
  /** Says that earlier workers' files are already in the tree (a resume): from then on any REFUSED is a stop. */
  markRan: () => void;
  /** One dispatched worker: its fault is the stop `station-fault`, an unreadable report `report-unreadable`; the report is returned whatever its status. */
  worker: (dispatchArgs: string[], reportFile: string) => Report;
};

/** `once`: a worker's fault is not tried again here, it is the caller's stop (a Step's failures go to the factory-orchestrator). */
export function createRunner(stop: (reason: string, lines: string[]) => never, o: { once?: boolean } = {}): Runner {
  let workerRan = false;
  const run: Runner["run"] = (fn, a) => {
    const c = capture(() => fn(a));
    if (c.finish === null) return { ok: true, reason: String(c.result), lines: c.lines };
    const finish: Finish = c.finish;
    if (finish.verdict === "REFUSED") {
      if (!workerRan) throw finish;
      return stop(`refused-${finish.reason}`, [`REFUSED ${finish.reason}`, ...c.lines]);
    }
    return { ok: false, reason: finish.reason, lines: c.lines };
  };
  const worker: Runner["worker"] = (dispatchArgs, reportFile) => {
    const r = run(cmdDispatch, [...dispatchArgs, ...(o.once === true ? ["--once"] : [])]);
    if (!r.ok) return stop("station-fault", r.lines);
    workerRan = true;
    const report = readJson<Report>(reportFile);
    if (report === null) return stop("report-unreadable", [reportFile]);
    return report;
  };
  return { run, markRan: () => void (workerRan = true), worker };
}

/** `.run-logs/<slug>/reports/<station>-<label>-a<attempt>.json`, where a dispatch writes its report. */
export const reportFileOf = (slug: string, station: string, label: string | number, attempt: number): string => path.join(runDir(slug), "reports", `${station}-${label}-a${attempt}.json`);

/** Every report a station made for a Step, by attempt. */
export function reportsOf<T extends Report>(slug: string, station: string, step: number): { attempt: number; file: string; report: T | null }[] {
  const dir = path.join(runDir(slug), "reports");
  const re = new RegExp(`^${station}-${step}-a(\\d+)\\.json$`);
  return (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
    .flatMap((f) => ((m) => (m === null ? [] : [{ attempt: Number(m[1]), file: path.join(dir, f) }]))(re.exec(f)))
    .sort((a, b) => a.attempt - b.attempt)
    .map((r) => ({ ...r, report: readJson<T>(r.file) }));
}

/** The next free attempt number of a Step's station: an earlier report is never written over. */
export const nextAttempt = (slug: string, station: string, step: number): number => (reportsOf(slug, station, step).at(-1)?.attempt ?? 0) + 1;
