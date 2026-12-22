#!/usr/bin/env node
// Checks docs/code-structure.md: folders, file names and who imports whom.
//   check.mjs                    every file of the repository
//   check.mjs --changed <path>…  these files only, and in one that is in HEAD only what was added since (the gate)
// Prints "FAIL <text>" and "WARN <text>" lines, then "STRUCTURE: OK|FAIL". Exits 1 on a FAIL. It reads imports as text:
// a guard against slips, not a compiler.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const changedOnly = args[0] === "--changed";
if (args.length && !changedOnly) {
  console.error("usage: aa check-structure [--changed <path>...]");
  process.exit(2);
}
const git = (...a) => spawnSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 });
const files = changedOnly ? args.slice(1) : git("ls-files", "-co", "--exclude-standard", "-z").stdout.split("\0").filter(Boolean);

const LAYERS = ["app", "features", "components", "modules", "lib", "styles"];
const BANNED = ["common", "shared", "util", "utils", "helper", "helpers", "misc", "core", "general"];
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ROUTE_FILES = /^(page|layout|template|loading|error|global-error|not-found|global-not-found|default|forbidden|unauthorized|route|actions|sitemap|robots|manifest|(icon|apple-icon|opengraph-image|twitter-image)\d*)$/;
const DRIVERS = /^(@supabase\/|@prisma\/client|drizzle-orm|kysely|pg$|postgres$|mysql2|mongodb$|mongoose$|better-sqlite3$|@neondatabase\/|@vercel\/postgres$|@planetscale\/|@libsql\/)/;
const ROLE = "(service|repository|validation|types)";

const found = { FAIL: [], WARN: [] };
const claude = fs.existsSync("CLAUDE.md") ? fs.readFileSync("CLAUDE.md", "utf8") : "";
const inSrc = (p) => p.replace(/^src\//, "");
const roleOf = (p) => p.match(new RegExp(`^modules/.*\\.${ROLE}(\\.[cm]?[jt]sx?)?$`))?.[1];

// What a file uses: its imports (paths in the repository start at src/), "fetch()" and "use client" / "use server".
function uses(file, source) {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
  const out = new Set();
  for (const m of code.matchAll(/(?:\bfrom|\bimport|\brequire)\s*\(?\s*["']([^"']+)["']/g)) {
    if (m[1].startsWith(".")) out.add(inSrc(path.posix.join(path.posix.dirname(file), m[1])));
    else if (/^[@~]\//.test(m[1])) out.add(inSrc(m[1].slice(2)));
    else out.add(`package:${m[1]}`);
  }
  if (/(^|[^.\w])fetch\s*\(/.test(code)) out.add("fetch()");
  for (const m of code.matchAll(/^\s*["'](use client|use server)["']/gm)) out.add(m[1]);
  return out;
}

function checkName(p, fail) {
  const parts = p.split("/");
  const [layer, domain] = parts;
  const name = parts.at(-1);
  const stem = name.replace(/\.[^.]+$/, "");
  if (layer === "app" && !ROUTE_FILES.test(stem)) fail("app/ holds routes only (page, layout, route, actions, ...); put a component in features/<domain>/ or components/");
  if (layer !== "features" && layer !== "modules") return;
  if (parts.length < 3) return fail(`it needs a domain folder: ${layer}/<domain>/`);
  if (BANNED.includes(domain) || !KEBAB.test(domain)) fail(`"${domain}" is not a domain name; use a business noun in kebab-case, such as orders`);
  if (parts.length > 3) return fail(`${layer}/${domain}/ has no subfolders`);
  if (layer === "modules" && !new RegExp(`^${domain}(\\.[a-z0-9-]+)?\\.${ROLE}\\.ts$`).test(name)) fail(`a module holds only ${domain}.service.ts, ${domain}.repository.ts, ${domain}.validation.ts and ${domain}.types.ts`);
  if (layer === "features" && !(name === `${domain}.client.ts` || (KEBAB.test(stem) && stem !== "index" && (name.endsWith(".tsx") || /^use-/.test(stem))))) fail(`a feature holds components (order-table.tsx), hooks (use-order-filters.ts) and ${domain}.client.ts`);
}

function checkUse(p, use, fail) {
  const [layer, domain] = p.split("/");
  const [toLayer, toDomain] = use.split("/");
  const role = roleOf(p);
  const toRole = roleOf(use);
  const isPackage = use.startsWith("package:");
  const pkg = use.slice(8);
  const no = (why) => fail(`uses ${isPackage ? pkg : use}: ${why}`);

  if (use === "use client") return layer === "app" && /\/(page|layout)\.[jt]sx?$/.test(p) ? fail('a page or layout is not "use client"; put the interactive part in a feature component') : undefined;
  if (use === "use server") return layer === "modules" ? fail('"use server" belongs in app/**/actions.ts, the controller') : undefined;
  if (use === "fetch()") return (layer === "features" && !p.endsWith(".client.ts")) || layer === "components" ? fail("calls fetch; browser calls go in features/<domain>/<domain>.client.ts") : undefined;

  if ((isPackage && DRIVERS.test(pkg)) || (toLayer === "lib" && toDomain?.startsWith("db") && !/^lib\/db\/transaction(\.|$)/.test(use))) {
    if (role !== "repository" && layer !== "lib") return no("only data access (*.repository.ts) and lib/ use the database client");
  }
  if (isPackage) return layer === "modules" && /^next(\/|$)/.test(pkg) ? no("the backend layers do not know Next.js; do it in the controller") : undefined;
  if (toRole === "repository" && !(["service", "repository"].includes(role) && toDomain === domain)) return no(role ? `call the ${toDomain} service instead` : "only that module's business layer calls its data access; call the service");
  if (layer === "lib" && ["modules", "features", "app", "components"].includes(toLayer)) return no("lib/ depends on no other layer");
  if (layer === "modules") {
    if (["app", "features", "components"].includes(toLayer)) return no("the backend never imports the frontend or a controller");
    if (toLayer === "lib" && toDomain === "http") return no("the backend layers do not know HTTP; do it in the controller");
    if (toRole === "service" && role !== "service") return no("only the business layer and controllers call a service");
  }
  if (layer === "features") {
    if (toRole === "service") return no("a component gets its data as props from the page");
    if (toLayer === "app") return no("a feature gets server actions as props from the page");
    if (toLayer === "features" && toDomain !== domain) return no("a feature never imports another feature; put them together in the page, or move the shared piece to components/");
  }
  if (layer === "components" && ["features", "modules", "app"].includes(toLayer)) return no("a shared component knows no domain");
}

let checked = 0;
const modules = new Set();
for (const file of files) {
  if (!/\.[cm]?[jt]sx?$/.test(file) || /\.d\.ts$|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)tests\//.test(file) || !fs.existsSync(file)) continue;
  const p = inSrc(file);
  const layer = p.split("/")[0];
  if (!LAYERS.includes(layer) && !file.startsWith("src/")) continue; // scripts, e2e and config files
  checked++;
  const fail = (text) => found.FAIL.push(`${file} ${text}`);
  const head = changedOnly ? git("show", `HEAD:./${file}`) : { status: 1 };
  const isNew = head.status !== 0;
  const source = fs.readFileSync(file, "utf8");
  if (isNew) {
    if (!LAYERS.includes(layer) && p.includes("/")) fail(`src/${layer}/ is not a folder of this structure (${LAYERS.join(", ")})`);
    checkName(p, fail);
  }
  const before = isNew ? new Set() : uses(file, head.stdout);
  for (const use of uses(file, source)) if (!before.has(use)) checkUse(p, use, fail);
  if (layer === "modules" && p.split("/").length > 2 && KEBAB.test(p.split("/")[1]) && !BANNED.includes(p.split("/")[1])) modules.add(p.split("/")[1]);
  const lines = source.split("\n").length;
  if (["service", "repository"].includes(roleOf(p)) && lines > 300 && (isNew || head.stdout.split("\n").length <= 300)) found.WARN.push(`${file} has ${lines} lines; split it by action, such as orders.checkout.service.ts`);
}
for (const m of modules) if (!new RegExp(`modules/${m}(?![\\w-])`).test(claude)) found.FAIL.push(`modules/${m} has no line in CLAUDE.md § Layout`);

for (const [level, texts] of Object.entries(found)) for (const t of texts) console.log(`${level} ${t}`);
console.log(`STRUCTURE: ${found.FAIL.length ? "FAIL" : "OK"} ${checked} file(s) checked`);
process.exit(found.FAIL.length ? 1 : 0);
