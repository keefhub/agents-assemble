// Managed by ci-cd-blueprint. Repository policy: static checks with no dependency. Run: node .github/cicd/policy.mjs
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const config = JSON.parse(fs.readFileSync(".github/cicd/config.json", "utf8"));
const MIGRATIONS = %%MIGRATIONS%%;
const ignore = new Set(config.policyIgnore ?? []);
const problems = [];
const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\0").filter(Boolean);

// 1. No environment file is tracked, apart from an example.
for (const f of files) {
  if (/(^|\/)\.env(\.[^/]*)?$/.test(f) && !/\.(example|sample|template|dist)$/.test(f) && !ignore.has(f)) problems.push(`${f}: an environment file must not be committed`);
}

// 2. No key-shaped text in the current files (history is not scanned). The match itself is never printed.
const SHAPES = [
  ["a private key", /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  ["an AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["an Anthropic key", /\bsk[-]ant[-][A-Za-z0-9_-]{20,}/],
  ["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})/],
  ["a Google OAuth client secret", /\bGOCSPX[-][A-Za-z0-9_-]{20,}/],
  ["a Slack token", /\bxox[abprs]-[A-Za-z0-9-]{20,}/],
  ["a Stripe live key", /\b[sr]k_live_[A-Za-z0-9]{20,}/],
  ["a Supabase secret key", /\bsb_secret_[A-Za-z0-9_-]{20,}/],
];
// A Supabase anon key is a JWT that is meant to be public; only a service_role one is a secret.
const hasServiceJwt = (text) => {
  for (const m of text.matchAll(/\beyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\./g)) {
    try {
      if (JSON.parse(Buffer.from(m[1], "base64url").toString()).role === "service_role") return true;
    } catch {}
  }
  return false;
};
for (const f of files) {
  if (ignore.has(f)) continue;
  const stat = fs.lstatSync(f, { throwIfNoEntry: false });
  if (!stat?.isFile()) continue; // deleted, a symlink or a submodule
  const bytes = fs.readFileSync(f);
  if (bytes.includes(0)) continue; // binary
  const text = bytes.toString("utf8");
  for (const [label, shape] of SHAPES) if (shape.test(text)) problems.push(`${f}: looks like it holds ${label}`);
  if (hasServiceJwt(text)) problems.push(`${f}: looks like it holds a Supabase service_role key`);
}

// 3. A migration tool that skips a misnamed or a second same-numbered file does so without failing, so it would never
// reach a database.
if (MIGRATIONS?.other || MIGRATIONS?.ordered) {
  const shape = new RegExp(MIGRATIONS.file);
  const seen = new Map();
  for (const f of files.filter((x) => x.startsWith(`${MIGRATIONS.dir}/`) && !ignore.has(x))) {
    const version = f.match(shape)?.[1];
    if (version === undefined) {
      if (MIGRATIONS.other && !new RegExp(MIGRATIONS.other).test(f)) problems.push(`${f}: must be named ${MIGRATIONS.hint}`);
      continue;
    }
    if (seen.has(version)) problems.push(`${f}: has the same version as ${seen.get(version)}`);
    seen.set(version, f);
  }
}

const inActions = process.env.GITHUB_ACTIONS === "true";
for (const p of problems) console.log(inActions ? `::error::${p}` : `FAIL ${p}`);
console.log(`policy: ${files.length} files checked, ${problems.length} problem(s)`);
process.exit(problems.length ? 1 : 0);
