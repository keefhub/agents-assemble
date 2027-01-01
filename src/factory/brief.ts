// `factory brief`: where a feature stands (steps done, current step, last gate, open stop, limits used).

import fs from "node:fs";
import path from "node:path";
import type { GateFile } from "./gates";
import { MAX_DECISIONS, MAX_RULINGS, failed, nameOf, nextLines } from "./ledger";
import { checkSlug, committedSteps, git, lastAttempt, parseArgs, readJson, refuse, runDir, say, treeHash } from "./lib";
import { MAX_CORRECTIONS, correctionCount } from "./planCorrection";
import { listSteps } from "./spec";

/** Spec revisions made so far: the commits `revise` makes after a blocked task. */
export function revisionCount(slug: string): number {
  return git(["log", "--format=%H", "-E", `--grep=^docs\\(${slug}\\): revise the spec after a blocked task`]).out.split("\n").filter(Boolean).length;
}

export function cmdBrief(args: string[]): string {
  const p = parseArgs(args, []);
  const slug = checkSlug(p.positional[0]);
  const steps = listSteps(slug);
  if (steps === null) return refuse(`no-section-8-in-docs/features/${slug}/spec.md`);

  const done = committedSteps(slug);
  const doneCount = steps.filter((s) => done.has(s)).length;
  const current = steps.find((s) => !done.has(s)) ?? null;

  const revisions = revisionCount(slug);

  say(`steps: ${doneCount}/${steps.length} done`);
  if (current === null) say("current step: none (all steps committed)");
  else say(`current step: ${current}, attempt ${Math.max(1, lastAttempt(slug, current))}`);

  const gates = fs.existsSync(runDir(slug)) ? fs.readdirSync(runDir(slug)).filter((f) => /^gate-\d+\.json$/.test(f)) : [];
  const latest = gates
    .map((f) => ({ f, t: fs.statSync(path.join(runDir(slug), f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)[0];
  if (latest === undefined) say("last gate: none");
  else {
    const g = readJson<GateFile>(path.join(runDir(slug), latest.f));
    if (g === null) say(`last gate: ${latest.f} unreadable`);
    else say(`last gate: step ${g.step} MECH ${g.mech}, tier ${g.tier}, escalate ${g.escalate.join(",") || "none"}, ${g.treeHash === treeHash(slug) ? "tree unchanged since" : "tree changed since"}`);
  }

  const stop = path.join(runDir(slug), "stop.md");
  if (fs.existsSync(stop)) say(`open stop: ${(/- Reason: (.*)/.exec(fs.readFileSync(stop, "utf8")) ?? [])[1] ?? "unknown"} (${stop})`);
  else say("open stops: none");

  const f = failed(slug);
  if (f?.ledger.open === true) for (const l of nextLines(slug, f.where, f.ledger)) say(l);
  if (f !== null) say(`decisions used for ${nameOf(f.where)}: ${f.ledger.decisions}/${MAX_DECISIONS}, rulings ${f.ledger.rulings}/${MAX_RULINGS}`);
  say(`limits used: spec revisions ${revisions}/2, plan corrections ${correctionCount(slug)}/${MAX_CORRECTIONS}`);
  return `${doneCount}/${steps.length} steps done`;
}
