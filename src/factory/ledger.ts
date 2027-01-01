// Who decides after a failure, and how often. The path where everything passes is code (`step`, `complete`). Every failure
// stops there and goes to the factory-orchestrator, which is told what went wrong and decides freely what to do about it. This file
// only counts, from `events.jsonl`:
//
//   - a failure (a `stop` event) must be answered by `factory decide` before `step` or `complete --verify` runs again;
//   - three decisions per failed step, whatever they were; then the main chat rules (`--by chat`), which gives three more;
//   - three rulings; then the step is left open for the owner, whose answer (`--by owner`) starts the count again;
//   - the count belongs to the step, not to the kind of failure, and ends when the step is committed. Completion (the e2e
//     run and the feature review, after the last step) has a count of its own, which ends when the feature review passes.

import fs from "node:fs";
import path from "node:path";
import { appendEvent, checkSlug, parseArgs, readEvents, refuse, runDir, say, takeLock, writeFileDeep } from "./lib";
import { eventWhy } from "./privacy";
import { listSteps } from "./spec";

export const MAX_DECISIONS = 3;
export const MAX_RULINGS = 3;

/** What failed: a Step, or the feature's completion. */
export type Where = number | "completion";
export type By = "orchestrator" | "chat" | "owner";
type Decided = { by: By; why: string; then: string | null };
export type Ledger = {
  /** A failure nobody has decided yet. */
  open: boolean;
  /** Decisions since the last ruling, and in all. */
  decisions: number;
  total: number;
  rulings: number;
  /** Every decision so far, with the stop that followed it. */
  history: Decided[];
};

const COMPLETION = "completion";
const fresh = (): Ledger => ({ open: false, decisions: 0, total: 0, rulings: 0, history: [] });

/** The file that keeps a decision in full; the event has its first line only. */
const noteFile = (slug: string, where: Where, n: number): string => path.join(runDir(slug), "decisions", `${where === COMPLETION ? COMPLETION : `step-${where}`}-${n}.md`);

function whereOf(e: Record<string, unknown>): Where | null {
  if (e.station === COMPLETION) return COMPLETION;
  return typeof e.step === "number" ? e.step : null;
}

/** The count of every step that failed and is not done yet, and the one that failed last. */
function read(slug: string): { all: Map<Where, Ledger>; last: Where | null } {
  const all = new Map<Where, Ledger>();
  let last: Where | null = null;
  const done = (w: Where): void => {
    all.delete(w);
    if (last === w) last = null;
  };
  for (const e of readEvents(slug)) {
    if (e.type === "completion" && e.outcome === "review-pass") done(COMPLETION);
    const where = whereOf(e);
    if (where === null) continue;
    if (e.type === "commit" && e.outcome === "committed") done(where);
    if (e.type !== "stop" && e.type !== "decision") continue;
    const l = all.get(where) ?? fresh();
    all.set(where, l);
    if (e.type === "stop") {
      l.open = true;
      last = where;
      const before = l.history[l.history.length - 1];
      if (before !== undefined && before.then === null) before.then = String(e.outcome);
      continue;
    }
    const by = e.outcome as By;
    l.history.push({ by, why: String(e.detail ?? ""), then: null });
    if (by === "orchestrator") {
      l.decisions++;
      l.total++;
      l.open = false;
    } else {
      // A ruling is carried out by the orchestrator's own decisions, so the failure stays open until it makes one.
      l.decisions = 0;
      l.rulings = by === "owner" ? 0 : l.rulings + 1;
    }
  }
  return { all, last };
}

export const ledgerOf = (slug: string, where: Where): Ledger => read(slug).all.get(where) ?? fresh();

/** What failed last and is not done yet, with its count; null when nothing is. */
export function failed(slug: string): { where: Where; ledger: Ledger } | null {
  const { all, last } = read(slug);
  return last === null ? null : { where: last, ledger: all.get(last) ?? fresh() };
}

export const nameOf = (where: Where): string => (where === COMPLETION ? "the completion" : `step ${where}`);

/** REFUSED `needs-a-decision` while the last failure here has no decision. */
export function requireDecision(slug: string, where: Where): void {
  const l = ledgerOf(slug, where);
  if (!l.open) return;
  say(`${nameOf(where)} failed and nobody has decided what to do: ${path.join(runDir(slug), "stop.md")}`);
  for (const line of nextLines(slug, where, l)) say(line);
  refuse("needs-a-decision");
}

/** Removes the last run's `stop.md` when a command starts, unless it still waits for a decision. */
export function clearStop(slug: string): void {
  if (failed(slug)?.ledger.open !== true) fs.rmSync(path.join(runDir(slug), "stop.md"), { force: true });
}

/** True when this failure is no longer the orchestrator's to decide. */
export const usedUp = (l: Ledger): boolean => l.decisions >= MAX_DECISIONS;

/** Whose turn it is, in words, with the command that records the answer. */
export function nextLines(slug: string, where: Where, l: Ledger): string[] {
  const command = (by: string): string => `npm run factory -- decide ${slug} --why <file>${by}`;
  if (!usedUp(l)) return [`NEXT: factory-orchestrator decides, decision ${l.decisions + 1} of ${MAX_DECISIONS} for ${nameOf(where)}: ${command("")}`];
  if (l.rulings < MAX_RULINGS) return [`NEXT: the ${MAX_DECISIONS} decisions for ${nameOf(where)} are used. The main chat rules, ruling ${l.rulings + 1} of ${MAX_RULINGS}: ${command(" --by chat")}`];
  return [`NEXT: the ${MAX_DECISIONS} decisions and ${MAX_RULINGS} rulings for ${nameOf(where)} are used. It is left open for the owner: ${command(" --by owner")} records the owner's answer`];
}

/** What was decided before on this failure, and what came of it. */
export function historyLines(slug: string, where: Where, l: Ledger): string[] {
  return l.history.map((d, i) => {
    let why = d.why;
    try {
      why = fs.readFileSync(noteFile(slug, where, i + 1), "utf8").trim();
    } catch {
      /* the event's line is what is left */
    }
    const who = d.by === "orchestrator" ? "factory-orchestrator" : d.by === "chat" ? "the main chat's ruling" : "the owner";
    return `${i + 1}. ${who}: ${why || "(no reason recorded)"}${d.then === null ? "" : `\n   After it: ${d.then}`}`;
  });
}

/** `factory decide <slug> --why <file or text> [--by chat|owner]`: answers the last failure, before anything is done about it. */
export function cmdDecide(args: string[]): string {
  const p = parseArgs(args, ["why", "by"]);
  const slug = checkSlug(p.positional[0]);
  if (p.positional.length > 1) refuse("too-many-arguments");
  const by = p.flags.by ?? "orchestrator";
  if (by !== "orchestrator" && by !== "chat" && by !== "owner") return refuse("bad-by");
  const given = p.flags.why;
  if (given === undefined) return refuse("missing-why");
  const why = (fs.existsSync(given) && fs.statSync(given).isFile() ? fs.readFileSync(given, "utf8") : given).trim();
  if (why === "") return refuse("empty-why");
  takeLock();
  const f = failed(slug);
  if (f === null || !f.ledger.open) return refuse("nothing-failed");
  const { where, ledger: l } = f;
  const turn = (): void => nextLines(slug, where, l).forEach(say);
  if (by === "orchestrator" && usedUp(l)) {
    turn();
    return refuse("decisions-used-up");
  }
  if (by === "chat" && l.rulings >= MAX_RULINGS) {
    turn();
    return refuse("rulings-used-up");
  }
  writeFileDeep(noteFile(slug, where, l.history.length + 1), why + "\n");
  const step = where === COMPLETION ? ((listSteps(slug) ?? []).at(-1) ?? null) : where;
  appendEvent({ type: "decision", slug, step, station: where === COMPLETION ? COMPLETION : null, outcome: by, detail: eventWhy(why) });
  if (by === "orchestrator") return `decision ${l.decisions + 1} of ${MAX_DECISIONS} for ${nameOf(where)}`;
  return by === "chat" ? `ruling ${l.rulings + 1} of ${MAX_RULINGS} for ${nameOf(where)}; factory-orchestrator has ${MAX_DECISIONS} more decisions` : `the owner's answer for ${nameOf(where)}; the count starts again`;
}
