#!/usr/bin/env node
// Installs the CI/CD blueprint into a repository. Shows a plan by default; writes only with --write.
// It never commits, pushes or calls the network, and never replaces a file it did not create. See README.md.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { planDatabase } from "./databases.mjs";
import { detectStacks } from "./stacks.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MARK = "Managed by ci-cd-blueprint.";
const die = (message) => {
  console.error(`init: ${message}`);
  process.exit(1);
};

let args;
try {
  args = parseArgs({
    options: {
      target: { type: "string", default: "." },
      write: { type: "boolean", default: false },
      update: { type: "boolean", default: false },
      production: { type: "string" },
      staging: { type: "string" },
      "node-version": { type: "string" },
      "node-script": { type: "string", multiple: true },
      check: { type: "string", multiple: true },
      database: { type: "string" },
      "database-engine": { type: "string" },
      "database-secret": { type: "string", multiple: true },
      "database-image": { type: "string" },
      "database-test-url": { type: "string" },
      migrations: { type: "string" },
      migrate: { type: "string" },
      "production-url": { type: "string" },
      "staging-url": { type: "string" },
      page: { type: "string", multiple: true },
      "deploy-status": { type: "string" },
      "no-codeql": { type: "boolean" },
      help: { type: "boolean", default: false },
    },
  }).values;
} catch (e) {
  die(`${e.message}\nSee README.md for the options.`);
}
if (args.help) {
  console.log(fs.readFileSync(path.join(HERE, "README.md"), "utf8"));
  process.exit(0);
}

const root = path.resolve(args.target);
const at = (rel) => path.join(root, rel);
const has = (rel) => fs.existsSync(at(rel));
const text = (rel) => fs.readFileSync(at(rel), "utf8");
const git = (...a) => {
  try {
    return execFileSync("git", ["-C", root, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
};
if (!has(".")) die(`${root} does not exist`);
const top = git("rev-parse", "--show-toplevel");
if (!top) die(`${root} is not a git repository (run git init first)`);
if (fs.realpathSync(top) !== fs.realpathSync(root)) die(`run it on the repository root, ${top}`);

const notes = [];
const old = has(".github/cicd/config.json") ? JSON.parse(text(".github/cicd/config.json")) : {};
const pick = (flag, saved, fallback) => args[flag] ?? saved ?? fallback;

// Branches. The production branch is never guessed: it decides what goes live.
const remoteHead = git("symbolic-ref", "--short", "refs/remotes/origin/HEAD").replace(/^origin\//, "");
const production = pick("production", old.production, remoteHead) || die("the production branch is not known; pass --production <branch>");
const staging = pick("staging", old.staging, "develop");
const REF = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
for (const b of [production, staging]) if (!REF.test(b) || b.includes("..")) die(`"${b}" is not a branch name this blueprint accepts`);
if (production === staging) die("the production and staging branches must differ");

// What the repository is made of. stacks.mjs knows the languages and databases.mjs the databases; nothing here does.
const files = execFileSync("git", ["-C", root, "ls-files", "-coz", "--exclude-standard"], { encoding: "utf8", maxBuffer: 1 << 28 })
  .split("\0")
  .filter((f) => f && !/(^|\/)(node_modules|vendor|\.venv|venv)\//.test(f) && has(f));
const MANIFESTS = /^(package\.json|requirements[^/]*\.txt|pyproject\.toml|Pipfile|Gemfile|go\.mod|composer\.json|pom\.xml|build\.gradle(\.kts)?|Cargo\.toml|config\/database\.yml|\.env\.(example|sample|template|dist))$|\.(cs|fs)proj$/;
const repo = { root, args, old, files, has, text, die, note: (n) => notes.push(n), ignored: (f) => Boolean(git("check-ignore", f)), manifests: files.filter((f) => MANIFESTS.test(f)).map(text).join("\n") };
const stacks = detectStacks(repo);
if (!stacks.length) notes.push("No language this blueprint knows was found in the repository root, so CI installs nothing: each --check runs on GitHub's plain Ubuntu runner.");
const checks = args.check ?? old.checks ?? stacks.flatMap((s) => s.checks);
if (!checks.length) die("no check to run was found; pass one --check \"<command>\" for each");
for (const c of checks) if (!c.trim() || /[\r\n]/.test(c) || c.includes("${{")) die(`--check "${c}" must be one non-empty line without \${{ }}`);
notes.push("If your lint or format check covers the whole repository, exclude .github/cicd and .github/workflows/cicd*.yml from it.");
const audits = stacks.map((s) => s.audit).filter(Boolean);

const database = planDatabase(repo, stacks);
const db = Boolean(database);
if (db) {
  notes.push(`Set the secret ${database.secrets.join(" and ")} on the GitHub environments staging and production (README, step 3). ${database.provider ? `For ${database.provider}, ${database.hint}` : database.hint[0].toUpperCase() + database.hint.slice(1)}.`);
  notes.push("Before the first merge, compare the pending list with each real database (README, step 3). A database whose tables were made by hand would get every migration.");
  if (!database.tried) notes.push("There is no throwaway server for this kind of database, so CI does not try the migrations before they reach staging.");
}

// Check after a deploy.
const smoke = {
  production: pick("production-url", old.smoke?.production, null),
  staging: pick("staging-url", old.smoke?.staging, null),
  paths: pick("page", old.smoke?.paths, ["/"]),
  statusContext: pick("deploy-status", old.smoke?.statusContext, has("vercel.json") || /@vercel\//.test(repo.manifests) ? "Vercel" : null),
};
for (const key of ["production", "staging"]) {
  if (!smoke[key]) continue;
  const url = URL.canParse(smoke[key]) ? new URL(smoke[key]) : null;
  if (url?.protocol !== "https:" || url.username || url.pathname !== "/" || url.search || url.hash) die(`--${key}-url must be an https address with no path, such as https://example.com`);
  smoke[key] = url.origin;
}
for (const p of smoke.paths) if (!/^\/(?!\/)[^\s\\]*$/.test(p)) die(`--page "${p}" must start with one /`);
const smokeOn = Boolean(smoke.production || smoke.staging);
// The name is never guessed: a wrong one would fail every merge after a long wait.
if (smokeOn && !smoke.statusContext) die('the host that deploys the site is not known; pass --deploy-status "<name>", the name it shows next to a deployed commit on GitHub ("Vercel" for Vercel), or --deploy-status none if it shows nothing');

// Security scan.
const codeqlWanted = args["no-codeql"] ? false : (old.codeql ?? true);
const scanned = stacks.filter((s) => s.codeql);
const codeql = codeqlWanted && scanned.length > 0;
if (codeqlWanted && !codeql) notes.push("CodeQL reads none of the languages found here, so it is left out.");
if (codeql) notes.push("CodeQL is free for public repositories only. For a private one, pass --no-codeql. If CodeQL default setup is on, turn it off first.");

const config = { blueprint: "1.1.0", production, staging, nodeVersion: stacks.find((s) => s.name === "Node")?.version ?? null, checks, database: database?.id ?? "none", ...(db ? { databaseSecrets: database.secrets, databaseOptions: database.options } : {}), smoke, codeql: codeqlWanted, policyIgnore: old.policyIgnore ?? [] };

// Rendering: whole-line ##if/##end blocks and %%NAME%% values.
const branches = [production, staging];
const flags = { db, dbtry: Boolean(database?.tried), dbpending: Boolean(database?.live.pending), dbverify: Boolean(database?.test.verify), prelude: Boolean(database?.prelude), smoke: smokeOn, vercel: smoke.statusContext === "Vercel", codeql, audit: audits.length > 0 };
const envLines = (env = {}) => Object.entries(env).map(([k, v]) => `          ${k}: ${v.startsWith("${{") ? v : JSON.stringify(v)}`).join("\n");
const service = database?.service;
const values = {
  BRANCHES: branches.map((b) => `"${b}"`).join(", "),
  PRODUCTION: production,
  STAGING: staging,
  SETUP: stacks.flatMap((s) => [...s.setup, ...s.install]).join("\n"),
  CHECKS: checks.map((c) => `      - name: ${JSON.stringify(c)}\n        run: |\n          ${c.trim()}`).join("\n"),
  MIGRATIONS: JSON.stringify(database?.rules ?? null),
  DB_SERVICE: service
    ? [
        "    services:",
        "      database:",
        `        image: ${service.image}`,
        ...(Object.keys(service.env).length ? ["        env:", envLines(service.env)] : []),
        "        ports:",
        `          - ${service.port}:${service.port}`,
        "        options: >-",
        `          --health-cmd "${service.health}"`,
        "          --health-interval 5s",
        "          --health-timeout 5s",
        "          --health-retries 30",
      ].join("\n")
    : "",
  DB_SETUP: database?.setup.join("\n") ?? "",
  DB_SECRETS: database?.secrets.join(" ") ?? "",
  DB_TEST_ENV: envLines(database?.test.env),
  DB_TEST_APPLY: database?.test.apply ?? "",
  DB_TEST_VERIFY: database?.test.verify ?? "",
  DB_LIVE_ENV: envLines(database?.live.env),
  DB_LIVE_PENDING: database?.live.pending ?? "",
  DB_LIVE_APPLY: database?.live.apply ?? "",
  GATE_NEEDS: ["source", "verify", "policy", db && "migrations"].filter(Boolean).join(", "),
  ENVIRONMENT: `\${{ github.ref_name == '${production}' && 'production' || 'staging' }}`,
  SMOKE_STEP: smoke.statusContext === "none" ? "Request the pages" : "Wait for the host, then request the pages",
  SMOKE_NEEDS: db ? "gate, migrate" : "gate",
  SMOKE_IF: `needs.gate.result == 'success'${db ? " && needs.migrate.result == 'success'" : ""}`,
  SMOKE_BRANCHES: JSON.stringify([smoke.production && production, smoke.staging && staging].filter(Boolean)),
  CODEQL: scanned.map((s) => `          - { language: ${s.codeql}, build: ${s.codeqlBuild ?? "none"} }`).join("\n"),
  AUDIT: audits.map((a) => [...a.setup, `      - if: \${{ !cancelled() }}`, `        run: ${a.run}`].join("\n")).join("\n"),
  PACKAGES: [...new Set(stacks.map((s) => s.dependabot).filter(Boolean))].map((name) => [`  - package-ecosystem: ${name}`, "    directory: /", `    target-branch: "${staging}"`, "    schedule:", "      interval: weekly", "    groups:", "      packages:", '        patterns: ["*"]', "    ignore:", '      - dependency-name: "*"', '        update-types: ["version-update:semver-major"]'].join("\n")).join("\n"),
};
function render(name) {
  const out = [];
  const stackOn = [];
  for (const line of fs.readFileSync(path.join(HERE, "templates", name), "utf8").split("\n")) {
    const open = line.match(/^##if (\w+)$/);
    if (open) {
      if (!(open[1] in flags)) die(`template ${name}: unknown block ${open[1]}`);
      stackOn.push(flags[open[1]]);
    } else if (line === "##end") stackOn.pop();
    else if (stackOn.every(Boolean)) {
      const filled = line.replace(/%%([A-Z_]+)%%/g, (_, key) => values[key] ?? die(`template ${name}: unknown value ${key}`));
      if (filled !== "" || line === "") out.push(filled);
    }
  }
  if (stackOn.length) die(`template ${name}: a block is not closed`);
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

const planned = [
  [".github/workflows/cicd.yml", render("cicd.yml")],
  [".github/cicd/policy.mjs", render("policy.mjs")],
];
if (codeql || audits.length) planned.push([".github/workflows/cicd-security.yml", render("cicd-security.yml")], [".github/workflows/cicd-security-weekly.yml", render("cicd-security-weekly.yml")]);
// A repository that already has Dependabot settings keeps them.
const DEPENDABOT = ".github/dependabot.yml";
const ownDependabot = has(".github/dependabot.yaml") || (has(DEPENDABOT) && !text(DEPENDABOT).includes(MARK));
if (ownDependabot) notes.push("Dependabot is set up here already; its settings are left alone.");
else planned.push([DEPENDABOT, render("dependabot.yml")]);
if (db) planned.push([".github/cicd/migrations.mjs", render("migrations.mjs")]);
if (database?.prelude) planned.push([".github/cicd/prelude.sql", render("prelude.sql")]);
if (smokeOn) planned.push([".github/cicd/smoke.mjs", render("smoke.mjs")]);

const actions = [];
const conflicts = [];
for (const [rel, body] of planned) {
  if (!has(rel)) actions.push(["create", rel, body]);
  else if (text(rel) === body) actions.push(["same", rel]);
  else if (!text(rel).includes(MARK)) conflicts.push(`${rel} exists and was not made by this blueprint`);
  else if (!args.update) conflicts.push(`${rel} differs from this version; pass --update to replace it (your edits to it would be lost)`);
  else if (git("status", "--porcelain", "--", rel)) conflicts.push(`${rel} has uncommitted changes; commit them first, so nothing is lost`);
  else actions.push(["update", rel, body]);
}
const managed = [".github/workflows/cicd.yml", ".github/workflows/cicd-security.yml", ".github/workflows/cicd-security-weekly.yml", ".github/cicd/migrations.mjs", ".github/cicd/prelude.sql", ".github/cicd/smoke.mjs"];
for (const rel of managed) if (has(rel) && !planned.some(([p]) => p === rel) && text(rel).includes(MARK)) notes.push(`${rel} is no longer used by these options; delete it by hand.`);
// Files that belong to the repository once created.
const configBody = JSON.stringify(config, null, 2) + "\n";
actions.push([!has(".github/cicd/config.json") ? "create" : text(".github/cicd/config.json") === configBody ? "same" : "update", ".github/cicd/config.json", configBody]);
const prTemplates = [".github/pull_request_template.md", ".github/PULL_REQUEST_TEMPLATE.md", ".github/PULL_REQUEST_TEMPLATE", "pull_request_template.md", "PULL_REQUEST_TEMPLATE.md", "docs/pull_request_template.md", "docs/PULL_REQUEST_TEMPLATE.md"];
if (!prTemplates.some(has)) actions.push(["create", ".github/pull_request_template.md", render("pull_request_template.md")]);

const others = has(".github/workflows") ? fs.readdirSync(at(".github/workflows")).filter((f) => /\.ya?ml$/.test(f) && !managed.includes(`.github/workflows/${f}`)) : [];
if (others.length) notes.push(`Other workflows are here already: ${others.join(", ")}. They are left alone. Remove any that build, migrate or deploy the same thing, or it will happen twice.`);
for (const [, rel] of actions) if (git("check-ignore", rel)) conflicts.push(`${rel} is ignored by git, so it would not reach GitHub`);

console.log(`Branches     ${staging} (staging) -> ${production} (production)`);
console.log(`Languages    ${stacks.map((s) => s.name).join(", ") || "none recognised"}`);
console.log(`Checks       ${checks.join("\n             ")}`);
console.log(`Database     ${db ? `${database.engineLabel}${database.provider ? ` on ${database.provider}` : ""}, migrated with ${database.label} from ${database.dir === "." ? "each app" : `${database.dir}/`}` : "none"}`);
console.log(`After deploy ${smokeOn ? `${[smoke.staging, smoke.production].filter(Boolean).join(", ")} (${smoke.paths.join(" ")})` : "not checked; pass --production-url and --staging-url"}`);
console.log(`Security     ${[codeql && "CodeQL", ...audits.map((a) => a.run)].filter(Boolean).join(", ") || "none"}\n`);
for (const [verb, rel] of actions) console.log(`${verb.padEnd(7)} ${rel}`);
for (const n of notes) console.log(`\nNOTE  ${n}`);
if (conflicts.length) {
  for (const c of conflicts) console.error(`\nSTOP  ${c}`);
  die("nothing was written");
}
if (!args.write) {
  console.log("\nThis is the plan; nothing was written. Run it again with --write.");
  process.exit(0);
}
for (const [verb, rel, body] of actions) {
  if (verb === "same") continue;
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
  fs.writeFileSync(at(rel), body);
}
console.log("\nWritten. Next: blueprints/ci-cd/README.md, step 2.");
