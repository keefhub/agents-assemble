#!/usr/bin/env node
// Checks the shape of what the plugin and the package ship, without running Claude Code:
//   - .claude-plugin/plugin.json, marketplace.json and hooks/hooks.json parse, and name what exists
//   - every agent file has front matter whose name is its file name, a description, and a model of opus|sonnet|haiku
//   - every skill directory has a SKILL.md whose name is the directory, with a description
//   - every path the docs, skills and agents cite as node_modules/agents-assemble/<path> exists in this repository
//   - every relative markdown link in skills/, agents/, docs/, templates/ and README.md resolves
//   - every file package.json "files" and "bin" name exists
// Prints one line per problem and exits 1 when there is any.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const problems = [];
const problem = (where, what) => problems.push(`${where}: ${what}`);
const rel = (p) => path.relative(ROOT, p);
const readJson = (p) => {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch (e) {
    problem(rel(p), `not valid JSON (${e.message})`);
    return null;
  }
};
const frontMatter = (file) => {
  const m = /^---\n([\s\S]*?)\n---/.exec(fs.readFileSync(file, "utf8"));
  if (!m) return null;
  const out = {};
  for (const line of m[1].split("\n")) {
    const kv = /^([A-Za-z-]+):\s*(.*)$/.exec(line);
    if (kv) out[kv[1]] = kv[2].trim().replace(/^"(.*)"$/, "$1");
  }
  return out;
};

// ---- manifests -------------------------------------------------------------------------------------------------
const plugin = readJson(path.join(ROOT, ".claude-plugin", "plugin.json"));
const market = readJson(path.join(ROOT, ".claude-plugin", "marketplace.json"));
const pkg = readJson(path.join(ROOT, "package.json"));
const hooks = readJson(path.join(ROOT, "hooks", "hooks.json"));
if (plugin && plugin.name !== "agents-assemble") problem(".claude-plugin/plugin.json", `name is ${plugin.name}, want agents-assemble`);
if (plugin && pkg && plugin.version !== pkg.version) problem(".claude-plugin/plugin.json", `version ${plugin.version} differs from package.json ${pkg.version}`);
if (market) {
  const entry = (market.plugins ?? []).find((p) => p.name === "agents-assemble");
  if (!entry) problem(".claude-plugin/marketplace.json", "lists no agents-assemble plugin");
  else if (!fs.existsSync(path.join(ROOT, entry.source, ".claude-plugin", "plugin.json"))) problem(".claude-plugin/marketplace.json", `source ${entry.source} holds no .claude-plugin/plugin.json`);
}
if (hooks) {
  for (const group of Object.values(hooks.hooks ?? {}).flat()) {
    for (const h of group.hooks ?? []) {
      const m = /\$\{CLAUDE_PLUGIN_ROOT\}\/([^"\s]+)/.exec(h.command ?? "");
      if (m && !fs.existsSync(path.join(ROOT, m[1]))) problem("hooks/hooks.json", `command runs ${m[1]}, which does not exist`);
    }
  }
}
if (pkg) {
  for (const f of pkg.files ?? []) if (!fs.existsSync(path.join(ROOT, f))) problem("package.json", `files names ${f}, which does not exist`);
  for (const [name, f] of Object.entries(pkg.bin ?? {})) if (!fs.existsSync(path.join(ROOT, f))) problem("package.json", `bin ${name} is ${f}, which does not exist`);
}

// ---- agents and skills -----------------------------------------------------------------------------------------
const agentsDir = path.join(ROOT, "agents");
for (const f of fs.readdirSync(agentsDir).filter((n) => n.endsWith(".md"))) {
  const fm = frontMatter(path.join(agentsDir, f));
  const where = `agents/${f}`;
  if (!fm) { problem(where, "no front matter"); continue; }
  if (fm.name !== f.replace(/\.md$/, "")) problem(where, `name is ${fm.name}, want ${f.replace(/\.md$/, "")}`);
  if (!fm.description) problem(where, "no description");
  if (!["opus", "sonnet", "haiku"].includes(fm.model)) problem(where, `model is ${fm.model ?? "missing"}, want opus, sonnet or haiku`);
}
const skillsDir = path.join(ROOT, "skills");
for (const d of fs.readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory())) {
  const file = path.join(skillsDir, d.name, "SKILL.md");
  const where = `skills/${d.name}/SKILL.md`;
  if (!fs.existsSync(file)) { problem(`skills/${d.name}`, "no SKILL.md"); continue; }
  const fm = frontMatter(file);
  if (!fm) { problem(where, "no front matter"); continue; }
  if (fm.name !== d.name) problem(where, `name is ${fm.name}, want ${d.name}`);
  if (!fm.description) problem(where, "no description");
}

// ---- cited paths and links -------------------------------------------------------------------------------------
const textFiles = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(md|ts|sh|mjs)$/.test(e.name)) textFiles.push(p);
  }
};
for (const d of ["skills", "agents", "docs", "templates", "src", "hooks", "examples"]) walk(path.join(ROOT, d));
textFiles.push(path.join(ROOT, "README.md"));

for (const file of textFiles) {
  const text = fs.readFileSync(file, "utf8");
  // A cited package path: node_modules/agents-assemble/<path>, up to a closing backtick, bracket, space or section sign.
  for (const m of text.matchAll(/node_modules\/agents-assemble\/([A-Za-z0-9_./-]+[A-Za-z0-9_-])/g)) {
    const target = m[1];
    if (target.includes("<") || target.endsWith("-")) continue;
    if (!fs.existsSync(path.join(ROOT, target))) problem(rel(file), `cites node_modules/agents-assemble/${target}, which this repository does not have`);
  }
  if (!file.endsWith(".md")) continue;
  for (const m of text.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
    const target = m[1];
    if (/^[a-z]+:/.test(target) || target.startsWith("node_modules/") || target.includes("<")) continue;
    // Links into the consuming repository (its own docs/features, CLAUDE.md, ...) cannot resolve here.
    // So can the links of a template file, which hold the paths of the document the template becomes.
    if ((file.includes(`${path.sep}templates${path.sep}`) || /TEMPLATE|template/.test(path.basename(file))) && !target.startsWith("../") && !target.startsWith("./")) continue;
    if (!fs.existsSync(path.resolve(path.dirname(file), target))) problem(rel(file), `links to ${target}, which does not exist`);
  }
}

if (problems.length > 0) {
  for (const p of problems) console.log(`FAIL ${p}`);
  console.log(`check-plugin: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`check-plugin: OK (${fs.readdirSync(agentsDir).length} agents, ${fs.readdirSync(skillsDir).length} skills, ${textFiles.length} files scanned)`);
