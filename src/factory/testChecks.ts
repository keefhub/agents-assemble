// What a test file checks, test by test: each declared test with its title and its assertions (every matcher with its
// arguments, whitespace removed: the same thing the gate's LOCKED check compares). It lets the conveyor hold a worker that
// was sent to change ONE old test to that test: every other test must keep its title and its assertions.
// It reads the source as text: a guard against slips, not a compiler.

import { titleInSource } from "./gates";

export type TestBlock = { title: string; text: string; checks: string[] };
export type TestChange = { title: string; action: "replace-test" | "remove-test" | "repair-test" };

/** The index just after the bracket that closes the one at `open`, or -1. Strings, templates, comments and regular
 *  expressions are skipped, so a bracket inside one never counts. */
export function closeOf(src: string, open: number): number {
  let depth = 0;
  let prev = "(";
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") {
      i = src.indexOf("\n", i);
      if (i === -1) return -1;
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      i = src.indexOf("*/", i + 2) + 1;
      if (i === 0) return -1;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === "\\") i++;
    } else if (c === "/" && /[(,=:[!&|?{};+]/.test(prev)) {
      let inClass = false;
      for (i++; i < src.length && (src[i] !== "/" || inClass); i++) {
        if (src[i] === "\\") i++;
        else if (src[i] === "[") inClass = true;
        else if (src[i] === "]") inClass = false;
      }
    } else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) return i + 1;
    }
    if (!/\s/.test(c)) prev = c;
  }
  return -1;
}

/** Every matcher call of a piece of source, `.not.toHaveText("Lamp")` as `not.toHaveText("Lamp")`, sorted. */
function checksOf(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/\.((?:not\.)?(?:resolves\.|rejects\.)?to[A-Z]\w*)\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const end = closeOf(src, open);
    out.push(m[1] + src.slice(open, end === -1 ? open + 1 : end).replace(/\s+/g, ""));
  }
  return out.sort();
}

/** The tests a source declares, and the assertions that stand outside every test (helpers, hooks). */
export function testBlocks(src: string): { tests: TestBlock[]; outside: string[] } {
  const tests: TestBlock[] = [];
  let outside = "";
  let at = 0;
  const call = /\b(?:test|it)(?:\.(?:skip|fixme|only|fail))?\(\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`)/g;
  for (const m of src.matchAll(call)) {
    if (m.index < at) continue; // text inside a test already read
    const end = closeOf(src, src.indexOf("(", m.index));
    const stop = end === -1 ? src.length : end;
    const text = src.slice(m.index, stop);
    outside += src.slice(at, m.index);
    tests.push({ title: m[1] ?? m[2] ?? m[3] ?? "", text, checks: checksOf(text) });
    at = stop;
  }
  return { tests, outside: checksOf(outside + src.slice(at)) };
}

const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** True when `source` declares a test the run reports under `title` (a template literal's `${...}` parts match any text). */
export const declares = (source: string, title: string): boolean => testBlocks(source).tests.some((t) => titleInSource(t.text, title));

/**
 * What a worker did to a test file beyond the changes it was sent to make (empty: nothing). A repaired test keeps its title
 * and its assertions; a replaced one loses its old title and leaves a test that asserts something; a removed one is gone; every
 * other test, and the assertions outside the tests, stay as they were.
 */
export function scopeViolations(before: string, after: string, changes: TestChange[]): string[] {
  const out: string[] = [];
  const old = testBlocks(before);
  const now = testBlocks(after);
  const wanted = (t: TestBlock): TestChange | undefined => changes.find((c) => titleInSource(t.text, c.title));
  const kept = (title: string): string[] | null => {
    const hits = now.tests.filter((t) => t.title === title);
    return hits.length === 0 ? null : hits.flatMap((t) => t.checks).sort();
  };
  const oldTitles = new Set(old.tests.map((t) => t.title));
  for (const title of oldTitles) {
    const blocks = old.tests.filter((t) => t.title === title);
    const change = blocks.map(wanted).find((c) => c !== undefined);
    const still = kept(title);
    if (change !== undefined && change.action !== "repair-test") {
      if (still !== null) out.push(`"${title}" is still there under its old title (${change.action === "remove-test" ? "remove it" : "give the replacement a new title that says what it checks now"})`);
      continue;
    }
    if (still === null) out.push(`"${title}" is gone, and it was not to be removed`);
    else if (!same(still, blocks.flatMap((t) => t.checks).sort())) out.push(`"${title}" checks something else now, and only how it runs may change`);
  }
  const added = now.tests.filter((t) => !oldTitles.has(t.title));
  const replaced = changes.filter((c) => c.action === "replace-test").length;
  if (added.length < replaced) out.push(`${replaced} test(s) were to be replaced and only ${added.length} new test(s) are there`);
  if (replaced === 0) for (const t of added) out.push(`"${t.title}" is a new test nobody asked for`);
  for (const t of added) if (t.checks.length === 0) out.push(`"${t.title}" asserts nothing`);
  if (!same(old.outside, now.outside)) out.push("the assertions outside the tests (helpers, hooks) changed");
  return out;
}
