#!/usr/bin/env node
// `aa init`: brings a repository up to the agents-assemble standard in one go: the feature pipeline's files and the
// CI/CD blueprint, then installs the packages. It adds what is missing, never replaces what is there, and never commits
// or pushes. --dry-run only shows the plan. Options it does not know are passed to ci-cd/init.mjs, which checks them.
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
  console.log("usage: aa init [--dry-run] [--no-cicd] [--no-install] [the options of blueprints/ci-cd/README.md]");
  process.exit(0);
}
const dryRun = argv.includes("--dry-run");
const cicd = !argv.includes("--no-cicd");
const OWN = ["--dry-run", "--no-cicd", "--no-install", "--write"]; // --write is the default now; still accepted
const passed = argv.filter((a) => !OWN.includes(a));
if (!cicd) for (const a of passed) if (a.startsWith("-") && !/^--(target|staging|production)(=|$)/.test(a)) die(`${a} is not an option that works with --no-cicd`);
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
const git = (...a) => (spawnSync("git", ["-C", root, ...a], { encoding: "utf8" }).stdout ?? "").trim();
const show = (value) => JSON.stringify(value, null, 2) + "\n";

if (!has(".git")) die(`${root} is not the root of a git repository (run git init first)`);
if (!has("package.json")) die("there is no package.json yet; create the app first (for example npx create-next-app@latest .). The feature pipeline runs as npm scripts. For the CI/CD alone, in any language: npx github:keefhub/agents-assemble cicd");

const pm = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : has("bun.lock") || has("bun.lockb") ? "bun" : "npm";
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
const staging = option("staging") ?? saved?.staging ?? "develop";
// The live branch: the remote's default branch, else main or master when only one of them exists. Never a wider guess.
function findProduction() {
  const remote = git("symbolic-ref", "--short", "refs/remotes/origin/HEAD").replace(/^origin\//, "");
  if (remote && remote !== staging) return remote;
  const branches = [git("symbolic-ref", "--short", "HEAD"), ...git("for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads", "refs/remotes/origin").split("\n").map((b) => b.replace(/^origin\//, ""))];
  const found = ["main", "master"].filter((b) => b !== staging && branches.includes(b));
  return found.length === 1 ? found[0] : undefined;
}
const production = option("production") ?? saved?.production ?? findProduction();
const cicdArgs = [...passed];
if (production && option("production") === undefined) cicdArgs.push("--production", production);
if (!saved && option("check") === undefined && option("node-script") === undefined) {
  const test = scripts.test && !/no test specified/.test(scripts.test) ? "test" : undefined;
  const names = [["typecheck", "type-check"].find((n) => scripts[n]), ["lint:new", "lint"].find((n) => scripts[n]), test, scripts.build && "build"];
  for (const name of names.filter(Boolean)) cicdArgs.push("--node-script", name);
}
const runCicd = (...extra) => spawnSync(process.execPath, [path.join(HERE, "ci-cd", "init.mjs"), ...cicdArgs, ...extra], { encoding: "utf8" });
let cicdPlan = "";
if (cicd) {
  const r = runCicd();
  if (r.status !== 0) {
    process.stderr.write(r.stdout + r.stderr + "To set up the pipeline without the CI/CD, add --no-cicd.\n");
    process.exit(1);
  }
  cicdPlan = r.stdout.replace(/\nThis is the plan;.*\n?$/s, "");
}

// ---- the pipeline's own files --------------------------------------------------------------------------------------
const name = pkg.name ?? path.basename(root);
const config = JSON.parse(template("agents-assemble.json"));
config.baseBranch = staging;
config.protectedBranches = [...new Set([staging, ...(production ? [production] : []), "main", "master"])];
config.codeStructure = Boolean(deps.next); // docs/code-structure.md is written for Next.js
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
const missing = ["node_modules", ".run-logs", "test-results", "playwright-report"].filter((l) => !lines.includes(l));
if (missing.length) plan(".gitignore", (ignore && !ignore.endsWith("\n") ? ignore + "\n" : ignore) + missing.map((l) => `${l}/\n`).join(""), missing.join(", "));

// ---- report, then write --------------------------------------------------------------------------------------------
console.log("Feature pipeline, skills and agents\n");
for (const [verb, rel, , why] of planned) console.log(`${verb.padEnd(7)} ${rel}${why && verb !== "create" ? ` (${why})` : ""}`);
if (!planned.length) console.log("Nothing to add.");
for (const n of notes) console.log(`\nNOTE  ${n}`);
if (cicd) console.log(`\nCI/CD\n\n${cicdPlan.trimEnd()}`);
if (dryRun) {
  console.log("\nThis is the plan; nothing was written. Run it again without --dry-run.");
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
const add = [pm, ...(pm === "npm" ? ["install"] : ["add"]), "-D", ...install];
let toInstall = install.length > 0;
let failed = false;
if (toInstall && !argv.includes("--no-install")) {
  console.log(`\nInstalling: ${add.join(" ")}\n`);
  failed = spawnSync(add[0], add.slice(1), { cwd: root, stdio: "inherit", shell: process.platform === "win32" }).status !== 0;
  toInstall = failed;
}
const repo = git("remote", "get-url", "origin").match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/)?.[1] ?? "<owner/name>";
const steps = [
  ...(toInstall ? [`Install the packages:  ${add.join(" ")}`] : []),
  'Open Claude Code here and say:  "Fill in the TODOs and placeholders in CLAUDE.md, .claude/repo-profile.md and docs/features/OVERVIEW.md from this repository"',
  `Commit on a branch and open a pull request into ${staging}`,
];
console.log(failed ? "\nThe files are written, but the install failed (see above). Next:" : "\nDone. Next:");
steps.forEach((s, i) => console.log(`  ${i + 1}. ${s}`));
if (cicd) {
  console.log(`\nTo make GitHub enforce the checks, once ${staging} and ${production} are both on GitHub and that pull request is merged:\n  npx aa github-setup --repo ${repo} --apply`);
  const { databaseSecrets } = json(".github/cicd/config.json");
  if (databaseSecrets) console.log(`This project has database migrations: before that merge, run the command above once and set the secret ${databaseSecrets.join(" and ")} on each environment (blueprints/ci-cd/README.md, steps 2 and 3).`);
}
process.exit(failed ? 1 : 0);
