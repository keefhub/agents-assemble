#!/usr/bin/env node
// `aa init`: brings a repository up to the agents-assemble standard in one go: the feature pipeline's files and the
// CI/CD blueprint. Shows a plan by default; writes only with --write. It adds what is missing, never replaces what is
// there, and never commits, pushes or calls the network. Every option except --no-cicd is passed to ci-cd/init.mjs.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATES = path.join(HERE, "..", "templates");
const die = (message) => {
  console.error(`init: ${message}`);
  process.exit(1);
};
const argv = process.argv.slice(2);
const option = (name) => {
  const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i < 0) return undefined;
  return argv[i].includes("=") ? argv[i].slice(name.length + 3) : argv[i + 1];
};
if (argv.includes("--help")) {
  console.log("usage: aa init [--write] [--no-cicd] [the options of blueprints/ci-cd/README.md]");
  process.exit(0);
}
const write = argv.includes("--write");
const cicd = !argv.includes("--no-cicd");
const root = path.resolve(option("target") ?? ".");
const at = (rel) => path.join(root, rel);
const has = (rel) => fs.existsSync(at(rel));
const text = (rel) => fs.readFileSync(at(rel), "utf8");
const template = (rel) => fs.readFileSync(path.join(TEMPLATES, rel), "utf8");
const json = (rel) => {
  try {
    return JSON.parse(text(rel));
  } catch (e) {
    return die(`${rel} is not plain JSON (${e.message}); nothing was written`);
  }
};
const show = (value) => JSON.stringify(value, null, 2) + "\n";

if (!has(".git")) die(`${root} is not the root of a git repository (run git init first)`);
if (!has("package.json")) die("there is no package.json yet; create the app first (for example npx create-next-app@latest .)");

const planned = [];
const notes = [];
const plan = (rel, body, why = "") => {
  if (!has(rel)) planned.push(["create", rel, body, why]);
  else if (text(rel) !== body) planned.push(["add to", rel, body, why]);
};
const createOnly = (rel, body) => (has(rel) ? undefined : plan(rel, body));

// ---- package.json: the scripts the pipeline calls by name ----------------------------------------------------------
const pkg = json("package.json");
const deps = { ...pkg.dependencies, ...pkg.devDependencies };
const scripts = { ...pkg.scripts };
const want = { factory: "aa factory", "check:task": "aa check-task", "check:spec": "aa check-spec", "step:packet": "aa step-packet", verify: "aa verify" };
if (has("tsconfig.json")) want.typecheck = "tsc --noEmit";
if (scripts.lint) want["lint:new"] = "npm run lint";
const added = [];
for (const [name, command] of Object.entries(want)) {
  if (!scripts[name]) {
    scripts[name] = command;
    added.push(name);
  } else if (command.startsWith("aa ") && scripts[name] !== command) notes.push(`The script "${name}" is "${scripts[name]}". The pipeline needs "${command}"; change it by hand.`);
}
for (const name of ["typecheck", "lint:new", "build"]) if (!scripts[name]) notes.push(`package.json has no "${name}" script. The pipeline runs it by name; add one.`);
if (added.length) plan("package.json", show({ ...pkg, scripts }), `scripts ${added.join(", ")}`);

// ---- the CI/CD blueprint: planned first, so its stop leaves everything untouched -----------------------------------
const saved = has(".github/cicd/config.json") ? json(".github/cicd/config.json") : null;
const cicdArgs = argv.filter((a) => a !== "--write" && a !== "--no-cicd");
if (!saved && option("check") === undefined) {
  const pm = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : "npm";
  const test = scripts.test && !/no test specified/.test(scripts.test) ? "test" : undefined;
  const names = [["typecheck", "type-check"].find((n) => scripts[n]), ["lint:new", "lint"].find((n) => scripts[n]), test, scripts.build && "build"];
  for (const name of names.filter(Boolean)) cicdArgs.push("--check", `${pm} run ${name}`);
}
const runCicd = (...extra) => spawnSync(process.execPath, [path.join(HERE, "ci-cd", "init.mjs"), ...cicdArgs, ...extra], { encoding: "utf8" });
let cicdPlan = "";
if (cicd) {
  const r = runCicd();
  if (r.status !== 0) {
    process.stderr.write(r.stdout + r.stderr);
    process.exit(1);
  }
  cicdPlan = r.stdout.replace(/\nThis is the plan;.*\n?$/s, "");
}

// ---- the pipeline's own files --------------------------------------------------------------------------------------
const staging = option("staging") ?? saved?.staging ?? "develop";
const production = option("production") ?? saved?.production;
const name = pkg.name ?? path.basename(root);
const config = JSON.parse(template("agents-assemble.json"));
config.baseBranch = staging;
config.protectedBranches = [...new Set([staging, ...(production ? [production] : []), "main", "master"])];
if (!has("src/app") && has("app")) config.screensDir = "app/";
createOnly(".claude/agents-assemble.json", show(config));
createOnly(".claude/repo-profile.md", template("repo-profile.md").replaceAll("<repository name>", name).replaceAll("`develop`", `\`${staging}\``));
createOnly("docs/features/OVERVIEW.md", template("docs/features/OVERVIEW.md").replaceAll("<repository name>", name));
createOnly("docs/factory/extension-points.md", template("docs/factory/extension-points.md").replaceAll("<repository name>", name));
if (!["ts", "mts", "js", "mjs"].some((ext) => has(`playwright.config.${ext}`))) {
  if (deps.next) createOnly("playwright.config.ts", template("playwright.config.ts"));
  else notes.push("There is no playwright.config.ts. The pipeline needs one that serves the built app (agents-assemble README, Requirements).");
} else if (!["ts", "mts", "js", "mjs"].some((ext) => has(`playwright.config.${ext}`) && text(`playwright.config.${ext}`).includes("VERIFY_PLAYWRIGHT_JSON"))) {
  notes.push("Your Playwright config does not write the JSON report the pipeline reads (agents-assemble README, Requirements).");
}

// settings.json: only keys that are missing.
const settings = has(".claude/settings.json") ? json(".claude/settings.json") : {};
const ours = JSON.parse(template("settings.json"));
const merged = { ...settings, model: settings.model ?? ours.model };
for (const key of ["extraKnownMarketplaces", "enabledPlugins"]) merged[key] = { ...ours[key], ...settings[key] };
if (JSON.stringify(merged) !== JSON.stringify(settings)) plan(".claude/settings.json", show(merged), "the plugin");

// CLAUDE.md: the sections the skills cite, then the shared workflow. Existing text stays first and unchanged.
const claude = has("CLAUDE.md") ? text("CLAUDE.md") : `# ${name}\n${has("AGENTS.md") ? "\n@AGENTS.md\n" : ""}`;
const sections = {
  Layout: "where things live: entry points, modules, tests",
  "Domain facts": "what the app is, who uses it and at what size, what it stores",
  Invariants: "the rules that break the app when broken",
  Conventions: "style and structure rules",
};
let body = claude.trimEnd() + "\n";
for (const [heading, hint] of Object.entries(sections)) if (!new RegExp(`^## ${heading}\\b`, "m").test(claude)) body += `\n## ${heading}\n\nTODO: ${hint}.\n`;
if (!/^# AI Agent Implementation Workflow$/m.test(claude)) body += "\n" + template("CLAUDE.workflow.md").replace(/^<!--.*?-->\s*/s, "");
if (body.trimEnd() !== claude.trimEnd()) plan("CLAUDE.md", body, "the pipeline's rules");

const ignore = has(".gitignore") ? text(".gitignore") : "";
const lines = ignore.split(/\r?\n/).map((l) => l.trim().replace(/^\/|\/$/g, ""));
const missing = [".run-logs", "test-results", "playwright-report"].filter((l) => !lines.includes(l));
if (missing.length) plan(".gitignore", (ignore && !ignore.endsWith("\n") ? ignore + "\n" : ignore) + missing.map((l) => `${l}/\n`).join(""), missing.join(", "));

// ---- report, then write --------------------------------------------------------------------------------------------
console.log("Feature pipeline, skills and agents\n");
for (const [verb, rel, , why] of planned) console.log(`${verb.padEnd(7)} ${rel}${why && verb !== "create" ? ` (${why})` : ""}`);
if (!planned.length) console.log("Nothing to add.");
for (const n of notes) console.log(`\nNOTE  ${n}`);
if (cicd) console.log(`\nCI/CD\n\n${cicdPlan.trimEnd()}`);
if (!write) {
  console.log("\nThis is the plan; nothing was written. Run it again with --write.");
  process.exit(0);
}
if (cicd) {
  const r = runCicd("--write");
  if (r.status !== 0) {
    process.stderr.write(r.stdout + r.stderr);
    process.exit(1);
  }
}
for (const [, rel, content] of planned) {
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
  fs.writeFileSync(at(rel), content);
}
const install = ["agents-assemble", "@playwright/test"].filter((d) => !deps[d]).map((d) => (d === "agents-assemble" ? "github:keefhub/agents-assemble" : d));
const add = has("pnpm-lock.yaml") ? "pnpm add -D" : has("yarn.lock") ? "yarn add -D" : "npm install -D";
const steps = [
  ...(install.length ? [`Install the packages:  ${add} ${install.join(" ")}`] : []),
  'Open Claude Code here and say:  "Fill in the TODOs and placeholders in CLAUDE.md, .claude/repo-profile.md and docs/features/OVERVIEW.md from this repository"',
  ...(cicd ? [`Commit on a branch, push it and ${staging}, then set up GitHub:  npx aa github-setup --repo <owner/name>  (a plan until you add --apply)`, `Open a pull request into ${staging}. Once it is merged, run github-setup with --apply again to turn on the branch rules`] : ["Commit on a branch and open a pull request"]),
];
console.log("\nWritten. Next:");
steps.forEach((s, i) => console.log(`  ${i + 1}. ${s}`));
if (cicd) console.log("\nA Supabase project also needs its database secrets before the first merge: blueprints/ci-cd/README.md, step 3.");
