// `factory affected <path>...`: which e2e specs a change to these files can break, read from the source and never from a run.
//
//   a spec -> the addresses it names ("/orders", `/api/orders/${id}`) -> the pages and routes that answer them, with the layouts
//   around them -> every file those import, and theirs. A spec is affected when a changed file is in that set. The spec's own
//   imports (e2e/support/...), a `src/` module it loads and a `src/` path it names as text count too.
//
// It reads the Next.js app router (`src/app`, or `app` at the root). It is an estimate: a page a test reaches only by clicking
// is found when another address leads there, not otherwise, and a break through stored data is not seen. The full suite, run
// outside the conveyor, is the net under it.

import fs from "node:fs";
import path from "node:path";
import { checkSlug, committedSteps, git, parseArgs, refuse, say } from "./lib";
import { citesDecision } from "./oldTests";
import { listSteps, readStep, specPath } from "./spec";
import { declares } from "./testChecks";

export type Affected = { spec: string; via: string[] };

const CODE = /\.(?:[cm]?[jt]sx?|css|scss)$/;
const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".css", "/index.ts", "/index.tsx", "/index.js", "/index.jsx"];
/** Files of a route folder that take part in every page below it. */
const AROUND = /^(?:layout|template|loading|error|not-found|default)\.[jt]sx?$/;
const ENTRY = /^(?:page|route)\.[jt]sx?$/;

const read = (p: string): string => {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return "";
  }
};
const isFile = (p: string): boolean => fs.existsSync(p) && fs.statSync(p).isFile();

/** The repository's code files: tracked, and new ones git does not ignore. */
function repoFiles(): string[] {
  return git(["ls-files", "-co", "--exclude-standard", "-z"]).out.split("\0").filter((p) => p !== "" && CODE.test(p) && fs.existsSync(p));
}

/** The repository files a source imports (static, dynamic and `require`), `@/` and `~/` read as `src/` or the root. */
function importsOf(file: string, source: string): string[] {
  const out = new Set<string>();
  for (const m of source.matchAll(/(?:\bfrom|\bimport|\brequire|@import)\s*\(?\s*["']([^"']+)["']/g)) {
    const bases = m[1].startsWith(".") ? [path.posix.join(path.posix.dirname(file), m[1])] : /^[@~]\//.test(m[1]) ? [`src/${m[1].slice(2)}`, m[1].slice(2)] : [];
    for (const base of bases) {
      // `./x.js` in TypeScript source means x.ts.
      const hit = [...EXTENSIONS.map((e) => base + e), base.replace(/\.js$/, ".ts"), base.replace(/\.jsx?$/, ".tsx")].find(isFile);
      if (hit !== undefined) {
        out.add(hit);
        break;
      }
    }
  }
  return [...out];
}

/** Follows `next` from the start files; the answer maps each file reached to the one that led to it (null for a start). */
function reach(starts: string[], next: (f: string) => string[]): Map<string, string | null> {
  const from = new Map<string, string | null>(starts.map((s) => [s, null]));
  const queue = [...starts];
  for (let f = queue.shift(); f !== undefined; f = queue.shift()) {
    for (const n of next(f)) {
      if (from.has(n)) continue;
      from.set(n, f);
      queue.push(n);
    }
  }
  return from;
}

type Route = { entry: string; files: string[]; segments: string[] };

/** Every page and route handler, with the address it answers and the layouts around it. */
function routesOf(files: string[]): Route[] {
  const root = files.some((f) => f.startsWith("src/app/")) ? "src/app" : "app";
  const inApp = files.filter((f) => f.startsWith(`${root}/`));
  return inApp
    .filter((f) => ENTRY.test(path.posix.basename(f)))
    .map((entry) => {
      const dir = path.posix.dirname(entry);
      const parts = dir === root ? [] : dir.slice(root.length + 1).split("/");
      // (group) and @slot folders are not in the address; (.)x intercepts x.
      const segments = parts.map((s) => s.replace(/^(?:\(\.{1,3}\))+/, "")).filter((s) => !/^\(.*\)$/.test(s) && !s.startsWith("@"));
      const around = inApp.filter((f) => AROUND.test(path.posix.basename(f)) && (path.posix.dirname(f) === root || dir === path.posix.dirname(f) || dir.startsWith(`${path.posix.dirname(f)}/`)));
      return { entry, files: [entry, ...around], segments };
    });
}

/** The addresses a source names, without query, hash and closing slash; a template's `${...}` is one unknown piece. */
export function addressesOf(source: string): string[] {
  const out = new Set<string>();
  for (const m of source.matchAll(/["'`](?:https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?|\$\{[^}`]*\})?(\/(?:[^"'`\\\s$]|\$\{[^}`]*\})*)["'`]/g)) {
    const address = m[1].replace(/\$\{[^}]*\}/g, UNKNOWN).replace(/[?#].*$/, "").replace(/(.)\/+$/, "$1");
    if (!address.startsWith("//")) out.add(address);
  }
  return [...out];
}

const UNKNOWN = "\u0001";

/** Whether a route answers an address, segment by segment. An unknown piece is a dynamic segment's value; with `loose` it may
 *  also stand for a fixed segment. */
function answers(route: Route, address: string, loose: boolean): boolean {
  const asked = address.split("/").filter((s) => s !== "");
  for (let i = 0; i < route.segments.length; i++) {
    const want = route.segments[i];
    if (/^\[\[\.\.\./.test(want)) return true;
    if (asked[i] === undefined) return false;
    if (/^\[\.\.\./.test(want)) return true;
    if (want.startsWith("[") || want === asked[i]) continue;
    const pieces = asked[i].split(UNKNOWN);
    if (!loose || pieces.length === 1 || !(want.startsWith(pieces[0]) && want.endsWith(pieces[pieces.length - 1]))) return false;
  }
  return asked.length === route.segments.length;
}

/** The routes an address leads to: those that answer it as written, and only when none does, those an unknown piece could mean. */
function routesFor(routes: Route[], address: string): Route[] {
  const exact = routes.filter((r) => answers(r, address, false));
  return exact.length > 0 ? exact : routes.filter((r) => answers(r, address, true));
}

/** The specs a change to `changed` can break, each with the way from it to the first changed file found; and the changed
 *  files that nothing here leads to (a config file, a script, a page no test names). */
export function affectedBy(changed: string[]): { affected: Affected[]; unmapped: string[] } {
  const files = repoFiles();
  const routes = routesOf(files);
  const sources = new Map<string, string>();
  const source = (f: string): string => {
    if (!sources.has(f)) sources.set(f, read(f));
    return sources.get(f) as string;
  };
  const imports = new Map<string, string[]>();
  const next = (f: string): string[] => {
    if (!imports.has(f)) imports.set(f, importsOf(f, source(f)));
    return imports.get(f) as string[];
  };
  const wanted = new Set(changed.map((c) => path.posix.normalize(c)));
  const found = new Set<string>();
  const affected: Affected[] = [];
  for (const spec of files.filter((f) => /^e2e\/.*\.spec\.[cm]?[jt]sx?$/.test(f)).sort()) {
    const own = [...reach([spec], next).keys()];
    const text = own.filter((f) => f.startsWith("e2e/")).map(source).join("\n");
    const named = [...text.matchAll(/["'`]((?:src|app)\/[A-Za-z0-9_./()[\]@-]+)["'`]/g)].map((m) => m[1]).filter(isFile);
    const pages = addressesOf(text).flatMap((a) => routesFor(routes, a)).flatMap((r) => r.files);
    const from = reach([...new Set([...own, ...named, ...pages])], next);
    const reached = [...from.keys()].filter((f) => wanted.has(f));
    for (const f of reached) found.add(f);
    const first = reached.find((f) => f !== spec);
    if (first === undefined) continue;
    const via: string[] = [];
    for (let f: string | null = first; f !== null; f = from.get(f) ?? null) via.unshift(f);
    affected.push({ spec, via: via[0] === spec ? via.slice(1) : via });
  }
  return { affected, unmapped: [...wanted].filter((w) => !found.has(w)) };
}

/** The files the Steps of a spec change or delete, the slice's own specs left out: what `affected` is asked about at spec time. */
const plannedChanges = (slug: string): string[] => [...new Set((listSteps(slug) ?? []).flatMap((n) => readStep(slug, n)?.files ?? []).filter((f) => f.verb !== "add" && !f.path.startsWith("e2e/")).map((f) => f.path))];

/** The spec lint's two rules about older tests (`check-spec.sh` prints these lines as they are). */
function lint(slug: string): void {
  const spec = read(specPath(slug));
  const steps = (listSteps(slug) ?? []).map((n) => readStep(slug, n)).filter((s): s is NonNullable<typeof s> => s !== null);
  let bad = 0;
  const failed = (text: string): void => {
    bad++;
    say(`FAIL RETIRES ${text}`);
  };
  for (const s of steps) {
    for (const l of s.retiresBad) failed(`Step ${s.number}: want \`replace|remove \`e2e/<file>.spec.ts\` "<the test's title>" — D<n>\`, got: ${l}`);
    for (const r of s.retires) {
      if (!s.files.some((f) => f.path === r.file && f.verb !== "add")) failed(`Step ${s.number} retires a test of ${r.file}, which its Files does not list as \`change\` or \`delete\``);
      if (!citesDecision(spec, r.decision)) failed(`Step ${s.number} retires "${r.title}" for "${r.decision}", which is not a Decision of this spec`);
      if (committedSteps(slug).has(s.number)) continue; // built: the old test is gone, and its line is history
      const old = git(["show", `HEAD:${r.file}`]);
      if (old.status !== 0) failed(`Step ${s.number} retires a test of ${r.file}, which is not in the last commit`);
      else if (!declares(old.out, r.title)) failed(`Step ${s.number} retires "${r.title}", which ${r.file} does not declare`);
    }
  }
  if (bad === 0) say(`PASS RETIRES ${steps.reduce((n, s) => n + s.retires.length, 0)} older test(s) retired, each by a Decision`);
  const known = spec + read(`docs/features/${slug}/impact.md`);
  const older = affectedBy(plannedChanges(slug)).affected.filter((a) => a.spec !== `e2e/${slug}.spec.ts`);
  const unnamed = older.filter((a) => !known.includes(a.spec));
  if (unnamed.length > 0) say(`WARN AFFECTED ${unnamed.length} older spec(s) the change can break are named in neither spec.md nor impact.md (open each: does a Decision contradict a test?): ${unnamed.map((a) => a.spec).join(", ")}`);
  else say(`PASS AFFECTED ${older.length} older spec(s) the change can break, all named`);
}

export function cmdAffected(args: string[]): string {
  const p = parseArgs(args, ["slug"], ["check"]);
  if (p.flags.slug !== undefined) {
    const slug = checkSlug(p.flags.slug);
    if (listSteps(slug) === null) return refuse(`no-section-8-in-${specPath(slug)}`);
    if (p.bools.has("check")) {
      lint(slug);
      return `${slug} checked`;
    }
    p.positional.push(...plannedChanges(slug));
  } else if (p.bools.has("check")) return refuse("check-needs---slug");
  if (p.positional.length === 0) return p.flags.slug === undefined ? refuse("no-paths") : "0 spec(s): no Step changes an existing file";
  const { affected, unmapped } = affectedBy(p.positional);
  for (const a of affected) say(`AFFECTED ${a.spec} (${a.via.join(" -> ")})`);
  for (const u of unmapped) say(`UNMAPPED ${u}: no spec leads to it`);
  return `${affected.length} spec(s) for ${p.positional.length} path(s)`;
}
