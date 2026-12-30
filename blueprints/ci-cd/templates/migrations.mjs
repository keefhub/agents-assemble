// Managed by ci-cd-blueprint. On a pull request: merged migrations are unchanged and, where the tool needs it, new ones
// come last. Reads the merge commit GitHub checks out: its first parent is the target branch.
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const MIGRATIONS = %%MIGRATIONS%%;
const ignore = new Set(JSON.parse(fs.readFileSync(".github/cicd/config.json", "utf8")).policyIgnore ?? []);
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 }).split("\0").filter(Boolean);
const shape = new RegExp(MIGRATIONS.file);
const isMigration = (f) => shape.test(f) && !ignore.has(f);
const changed = (filter) => git("diff", "--no-renames", "--name-only", "-z", `--diff-filter=${filter}`, "HEAD^1", "HEAD").filter(isMigration);

// 2 comes before 10, and 1.2 before 1.10.
const parts = (f) => f.match(shape)[1].split(/\D+/).filter(Boolean).map(BigInt);
function compare(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const [l, r] = [x[i] ?? 0n, y[i] ?? 0n];
    if (l !== r) return l < r ? -1 : 1;
  }
  return 0;
}

const problems = changed("MDT").map((f) => [f, "is already merged and must not be edited, renamed or deleted; add a new migration instead"]);
if (MIGRATIONS.ordered) {
  const last = git("ls-tree", "-r", "-z", "--name-only", "HEAD^1").filter(isMigration).sort(compare).at(-1);
  if (last) for (const f of changed("A")) if (compare(f, last) <= 0) problems.push([f, `must have a later version than the newest merged migration (${last}), or it would be skipped`]);
}
for (const [f, why] of problems) console.log(`::error file=${f}::${f} ${why}`);
if (!problems.length) console.log("Merged migrations are unchanged.");
process.exit(problems.length ? 1 : 0);
