// `factory stop`: records why a run ended, and with `--pr` opens (or updates) the draft pull request that carries it.

import fs from "node:fs";
import path from "node:path";
import { appendEvent, capture, checkSlug, fail, git, parseArgs, pushHead, refuse, requireWorkBranch, runDir, runId, say, scopeOf, scopeOfSlug, sh, takeLock, writeBrief, writeFileDeep, type Scope } from "./lib";
import { cmdBrief } from "./brief";
import { historyLines, ledgerOf, nameOf, nextLines, usedUp, type Where } from "./ledger";
import { failLines } from "./privacy";
import { isKnownStop, stopTokenFor } from "./stops";
import { loadConfig } from "./config";

const REASON = /^[a-z0-9][a-z0-9-]*$/;

/** Writes .run-logs/<slug>/stop.md and the `stop` event. Returns the text written. The reason is a token of stops.ts. With
 *  `where` (a Step or the completion) it is a failure the factory-orchestrator decides (ledger.ts): the text then also says where
 *  the evidence is, what was decided before, and whose turn it is. */
export function writeStop(s: string | Scope, reason: string, detailFile?: string, where?: Where, step?: number | null): string {
  const scope = scopeOf(s);
  const slug = scope.slug;
  if (!REASON.test(reason)) return refuse("bad-reason");
  if (!isKnownStop(reason)) return refuse("unknown-stop-token");
  if (detailFile !== undefined && !fs.existsSync(detailFile)) return refuse("detail-missing");
  appendEvent({ type: "stop", slug: scope, step: where === undefined ? null : (step ?? null), station: where === "completion" ? where : null, outcome: reason, detail: detailFile === undefined ? null : path.basename(detailFile) });
  const next = where === undefined ? [] : nextLines(slug, where, ledgerOf(slug, where));
  const body = [
    `# Stop: ${slug}`,
    "",
    `- Reason: ${reason}`,
    `- Time: ${new Date().toISOString()}`,
    `- Run: ${runId(slug)}`,
    ...next.map((l) => `- ${l}`),
    ...(detailFile === undefined ? [] : ["", "## What went wrong", "", fs.readFileSync(detailFile, "utf8").trimEnd()]),
    ...(where === undefined ? [] : evidence(slug, where)),
    "",
  ].join("\n");
  const file = path.join(runDir(slug), "stop.md");
  writeFileDeep(file, body);
  say(`wrote ${file}`);
  for (const l of next) say(l);
  return body;
}

/** Where to look, as paths: the code names no cause and no agent, that is the decision. */
function evidence(slug: string, where: Where): string[] {
  const dir = runDir(slug);
  const before = historyLines(slug, where, ledgerOf(slug, where));
  return [
    "",
    "## Where to look",
    "",
    `- The plan: docs/features/${slug}/spec.md${where === "completion" ? "" : ` (Step ${where})`}`,
    `- Everything each worker ran and said, a file per worker: ${dir}/workers/`,
    `- What the workers reported: ${dir}/reports/; what they were told: ${dir}/briefs/`,
    `- What happened so far: docs/features/${slug}/events.jsonl`,
    `- The work in the tree: \`git status\` and \`git diff\``,
    ...(before.length === 0 ? [] : ["", `## Decided before on ${nameOf(where)}`, "", ...before]),
  ];
}

/** `owner/repo` from the origin's configured address (https, ssh, scp-like or a plain path: the last two segments). */
export function ownerRepo(): { owner: string; repo: string } {
  const url = git(["config", "--get", "remote.origin.url"]).out.trim();
  if (url === "") return refuse("no-origin");
  const parts = url.replace(/\/+$/, "").replace(/\.git$/, "").split(/[/:]/).filter(Boolean);
  const [owner, repo] = parts.slice(-2);
  if (parts.length < 2 || !/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) return refuse("origin-unparseable");
  return { owner, repo };
}

export function gh(args: string[]): { ok: boolean; out: string; err: string } {
  const r = sh(process.env.FACTORY_GH_BIN || "gh", args, { input: "" });
  return { ok: r.status === 0 && !r.error, out: r.stdout ?? "", err: ((r.stderr ?? "") + (r.error ? String(r.error.message) : "")).trim() };
}

const MAX_BODY = 60_000;

export type StopMeta = { step?: number | null; attempt?: number | null; detailFile?: string };

function prFacts(slug: string, reason: string, meta: StopMeta): string[] {
  const facts = [`- Token: \`${reason}\``, `- Run: ${runId(slug)}`];
  if (meta.step != null) facts.push(`- Step: ${meta.step}`);
  if (meta.attempt != null) facts.push(`- Attempt: ${meta.attempt}`);
  if (meta.detailFile !== undefined) {
    facts.push(`- Detail: \`${meta.detailFile}\` (in the run's working directory; it is not committed)`);
    let text = "";
    try {
      text = fs.readFileSync(meta.detailFile, "utf8");
    } catch {
      /* the path is still worth naming */
    }
    const lines = failLines(text);
    if (lines.length > 0) facts.push("", "Failing lines:", "", "```", ...lines, "```");
  }
  return facts;
}

/** Pushes the branch and opens a draft pull request into the base branch, or appends the stop to the open one.
 *  Returns what happened, as "opened draft pull request <url>" or "updated draft pull request #N". Only commits are
 *  pushed: work a failed step left uncommitted stays in the working tree. */
export function openDraftPr(slug: string, reason: string, meta: StopMeta, branch: string): string {
  const { owner, repo } = ownerRepo();
  if (!pushHead()) fail("push-failed");
  const briefLines = capture(() => cmdBrief([slug]));
  const section = [
    `## Factory stop: ${reason}`,
    "",
    ...prFacts(slug, reason, meta),
    "",
    "## Brief",
    "",
    "```",
    briefLines.finish !== null && briefLines.finish.verdict !== "OK" ? `(brief unavailable: ${briefLines.finish.reason})` : briefLines.lines.join("\n"),
    "```",
  ].join("\n");

  const head = `${owner}:${branch}`;
  const found = gh(["api", `repos/${owner}/${repo}/pulls?head=${encodeURIComponent(head)}&state=open`]);
  if (!found.ok) {
    say(found.err.split("\n")[0]);
    fail("gh-failed");
  }
  let open: { number?: number; body?: string | null }[] = [];
  try {
    const parsed: unknown = JSON.parse(found.out || "[]");
    if (Array.isArray(parsed)) open = parsed as typeof open;
  } catch {
    fail("gh-answer-unreadable");
  }
  const existing = open.find((x) => typeof x.number === "number");
  const clip = (t: string, max: number): string => (t.length > max ? t.slice(0, max) + "\n\n(cut)" : t);
  if (existing !== undefined) {
    // The newest section is kept whole (up to half the limit); it is the old body that gives way.
    const newest = `\n\n---\n\n${clip(section, MAX_BODY / 2)}`;
    const body = clip((existing.body ?? "").trimEnd(), Math.max(0, MAX_BODY - newest.length - 10)) + newest;
    const patched = gh(["api", "--method", "PATCH", `repos/${owner}/${repo}/pulls/${existing.number}`, "-f", `body=${body}`]);
    if (!patched.ok) {
      say(patched.err.split("\n")[0]);
      fail("gh-failed");
    }
    return `updated draft pull request #${existing.number}`;
  }
  const created = gh([
    "api",
    "--method",
    "POST",
    `repos/${owner}/${repo}/pulls`,
    "-f",
    `title=Factory stopped: ${slug} (${reason})`,
    "-f",
    `head=${branch}`,
    "-f",
    `base=${loadConfig().baseBranch}`,
    "-f",
    `body=${clip(section, MAX_BODY)}`,
    "-F",
    "draft=true",
  ]);
  if (!created.ok) {
    say(created.err.split("\n")[0]);
    fail("gh-failed");
  }
  let url = "";
  try {
    url = String((JSON.parse(created.out) as { html_url?: string }).html_url ?? "");
  } catch {
    /* the pull request exists; the address is only for the human line */
  }
  say(`draft pull request: ${url || "(address not returned)"}`);
  return `opened draft pull request${url === "" ? "" : ` ${url}`}`;
}

/** The stop of a failed command: writes it and, when `branch` is given, opens or updates the draft pull request. A pull
 *  request fault never hides the stop's own reason; the note it returns goes after the reason on the machine line. */
function recordStop(s: string | Scope, reason: string, detailFile: string, branch: string | null, meta: StopMeta, where?: Where): string {
  const slug = scopeOf(s).slug;
  writeStop(s, reason, detailFile, where, meta.step);
  // A failure the orchestrator still decides is not news for a pull request: only one it could not settle is.
  if (branch === null || (where !== undefined && !usedUp(ledgerOf(slug, where)))) return "";
  const c = capture(() => openDraftPr(slug, reason, { ...meta, detailFile }, branch));
  return c.finish === null ? ` (${c.result})` : ` (draft pull request not opened: ${c.finish.reason})`;
}

export type StopOptions = { detailName: string; branch: string | null; step?: number | null; attempt?: number | null; where?: Where };

/** Records a failure: the real stop token (an unknown one becomes `step-failed`, the reason kept in the detail), the detail in
 *  full, `stop.md`, the event and, when it is no longer the orchestrator's to decide, the draft pull request. Returns the token and the note. */
export function recordFailure(s: string | Scope, reason: string, lines: string[], o: StopOptions): string {
  const slug = scopeOf(s).slug;
  const token = stopTokenFor(reason);
  const detail = path.join(runDir(slug), "briefs", `${o.detailName}.md`);
  // In full: whoever decides reads this file, and a cut line may be the one that says why.
  writeFileDeep(detail, `# Stopped: ${token}\n\n\`\`\`\n${(token === reason.split(" ")[0] ? lines : [`reason: ${reason}`, ...lines]).join("\n")}\n\`\`\`\n`);
  return `${token}${recordStop(s, token, detail, o.branch, { step: o.step, attempt: o.attempt }, o.where)}`;
}

/** Ends a run that failed after work was done: the failure is recorded, then FAIL. */
export function failWithStop(s: string | Scope, reason: string, lines: string[], o: StopOptions): never {
  return fail(recordFailure(s, reason, lines, o));
}

export function cmdStop(args: string[]): string {
  const p = parseArgs(args, ["detail"], ["pr"]);
  const slug = checkSlug(p.positional[0]);
  const scope = scopeOfSlug(slug); // decided once: a goal's events go to its own file
  const reason = p.positional[1];
  if (reason === undefined || !REASON.test(reason)) return refuse("bad-reason");
  if (!isKnownStop(reason)) return refuse("unknown-stop-token");
  let branch = "";
  if (p.bools.has("pr")) {
    // Checked before anything is written: a stop on a protected branch or a detached HEAD opens no pull request.
    branch = requireWorkBranch();
    takeLock();
  }
  writeStop(scope, reason, p.flags.detail);
  if (!p.bools.has("pr")) return reason;
  return `${reason}; ${openDraftPr(slug, reason, { detailFile: p.flags.detail }, branch)}`;
}
