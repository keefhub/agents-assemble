#!/usr/bin/env node
// Self-test of the blueprint: installs it into throwaway repositories and runs what it generated. No network, no GitHub.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "cicd-selftest-"));
process.on("exit", () => fs.rmSync(TMP, { recursive: true, force: true }));
const sh = (cmd, a, cwd, env = {}, input) => {
  const r = spawnSync(cmd, a, { cwd, encoding: "utf8", input, env: { ...process.env, ...env } });
  return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
};
const lintable = sh("actionlint", ["-version"], TMP).code === 0;
let n = 0;
function repo(files, branch = "main") {
  const dir = path.join(TMP, `r${n++}`);
  fs.mkdirSync(dir);
  sh("git", ["init", "-q", "-b", branch], dir);
  for (const [k, v] of Object.entries({ "user.email": "t@example.test", "user.name": "t", "commit.gpgsign": "false" })) sh("git", ["config", k, v], dir);
  put(dir, files);
  return dir;
}
function put(dir, files) {
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), typeof body === "string" ? body : JSON.stringify(body));
  }
}
const commit = (dir) => (sh("git", ["add", "-A"], dir), assert.equal(sh("git", ["commit", "-qm", "x", "--allow-empty"], dir).code, 0));
const init = (dir, ...a) => sh("node", [path.join(HERE, "init.mjs"), "--target", dir, ...a], TMP);
const read = (dir, f) => fs.readFileSync(path.join(dir, f), "utf8");
const CI = ".github/workflows/cicd.yml";
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const ok = (r) => (assert.equal(r.code, 0, r.out), r);
const stops = (r, why) => (assert.notEqual(r.code, 0, r.out), assert.match(r.out, why), r);
// The script of one named step, exactly as the runner would get it.
function step(yaml, name) {
  const lines = yaml.split("\n");
  const i = lines.findIndex((l) => l.trim() === `- name: ${name}`);
  assert.ok(i >= 0, `no step "${name}"`);
  const j = lines.findIndex((l, k) => k > i && /^\s+run: \|$/.test(l));
  const pad = lines[j].search(/\S/) + 2;
  const body = [];
  for (let k = j + 1; k < lines.length && (lines[k] === "" || lines[k].search(/\S/) >= pad); k++) body.push(lines[k].slice(pad));
  return body.join("\n");
}
const bash = (script, cwd, env) => sh("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], cwd, env);

const NODE = { "package.json": { scripts: { lint: "true", build: "true", test: 'echo "Error: no test specified" && exit 1' }, dependencies: { a: "^1" } }, "package-lock.json": {} };
const DB = { "supabase/migrations/20260101000000_a.sql": "select 1;" };

test("every combination renders a valid workflow", () => {
  const stacks = [
    [NODE, []],
    [{ "package.json": { packageManager: "bun@1.3.0", scripts: { build: "x" } }, "bun.lock": "{}" }, []],
    [{ ...NODE, ".nvmrc": "22" }, []],
    [{ "package.json": { packageManager: "pnpm@10.0.0", scripts: { build: "x" } }, "pnpm-lock.yaml": "" }, []],
    [{ "package.json": { scripts: { build: "x" } }, "yarn.lock": "# v1" }, []],
    [{ "package.json": { packageManager: "yarn@4.0.0", scripts: { build: "x" } }, "yarn.lock": "__metadata:\n" }, []],
    [{ "package.json": {}, "package-lock.json": {} }, ["--check", "node index.js"]],
  ];
  for (const [files, a] of stacks) {
    for (const scan of [[], ["--no-codeql"]]) {
      for (const db of [{}, DB]) {
        for (const smoke of [[], ["--production-url", "https://example.com", "--deploy-status", "Vercel"]]) {
          const dir = repo({ ...files, ...db });
          ok(init(dir, "--production", "main", "--write", ...a, ...scan, ...smoke));
          for (const f of fs.readdirSync(path.join(dir, ".github/workflows"))) {
            const y = read(dir, `.github/workflows/${f}`);
            assert.doesNotMatch(y, /%%|##if|##end|undefined|"null"/);
          }
          const y = read(dir, CI);
          assert.equal(/^  migrate:/m.test(y), db === DB);
          assert.equal(/^  smoke:/m.test(y), smoke.length > 0);
          assert.match(read(dir, ".github/dependabot.yml"), /target-branch: "develop"/);
          const sec = ".github/workflows/cicd-security.yml";
          if (!scan.length) assert.match(read(dir, sec), /codeql-action/);
          else if (fs.existsSync(path.join(dir, sec))) assert.doesNotMatch(read(dir, sec), /codeql-action/);
          const jobs = [...y.matchAll(/^  (\w+):$/gm)].map((m) => m[1]).filter((j) => ["source", "verify", "policy", "migrations"].includes(j));
          assert.equal(y.match(/needs: \[(.*)\]/)[1], jobs.join(", "), "the gate must wait for every check");
          if (lintable) ok(sh("actionlint", [], dir));
        }
      }
    }
  }
});
test("the plan writes nothing; writing is repeatable", () => {
  const dir = repo(NODE);
  ok(init(dir, "--production", "main"));
  assert.ok(!fs.existsSync(path.join(dir, ".github")));
  ok(init(dir, "--production", "main", "--write"));
  assert.doesNotMatch(ok(init(dir, "--write")).out, /^(create|update)/m);
  assert.doesNotMatch(read(dir, CI), /npm run test/, "the placeholder test script is not a check");
});
test("it keeps the repository's own files", () => {
  const dir = repo({ ...NODE, [CI]: "name: mine\n" });
  stops(init(dir, "--production", "main", "--write", "--update"), /was not made by this blueprint/);
  assert.equal(read(dir, CI), "name: mine\n");
  assert.ok(!fs.existsSync(path.join(dir, ".github/cicd")), "a stop writes nothing at all");
  const own = repo({ ...NODE, ".github/PULL_REQUEST_TEMPLATE.md": "mine", ".github/workflows/ci.yml": "on: push", ".github/dependabot.yml": "version: 2" });
  assert.match(ok(init(own, "--production", "main", "--write")).out, /ci\.yml/);
  assert.equal(read(own, ".github/PULL_REQUEST_TEMPLATE.md"), "mine");
  assert.equal(read(own, ".github/dependabot.yml"), "version: 2");
});
test("an update needs --update and committed files, and keeps the choices", () => {
  const dir = repo(NODE);
  ok(init(dir, "--production", "main", "--staging", "sit", "--write"));
  commit(dir);
  stops(init(dir, "--node-version", "22", "--write"), /pass --update/);
  ok(init(dir, "--node-version", "22", "--write", "--update"));
  assert.match(read(dir, CI), /node-version: "22"/);
  assert.doesNotMatch(read(dir, CI), /develop/);
  stops(init(dir, "--node-version", "20", "--write", "--update"), /uncommitted/);
});
test("it stops instead of guessing", () => {
  stops(init(repo(NODE)), /production branch is not known/);
  stops(init(repo({}), "--production", "main"), /no check to run/);
  stops(init(repo(NODE), "--production", "main", "--production-url", "https://example.com"), /host that deploys the site is not known/);
  stops(init(repo({ "package.json": {}, "package-lock.json": {} }), "--production", "main"), /no check to run/);
  stops(init(repo({ "package.json": NODE["package.json"] }), "--production", "main"), /no lockfile/);
  stops(init(repo({ ...NODE, "yarn.lock": "" }), "--production", "main"), /more than one lockfile/);
  stops(init(repo({ "package.json": {}, "pnpm-lock.yaml": "" }), "--production", "main"), /packageManager/);
  stops(init(repo(NODE), "--production", "main", "--staging", "main"), /must differ/);
  stops(init(repo(NODE), "--production", "a'b"), /branch name/);
  stops(init(repo(NODE), "--production", "main", "--check", "echo ${{ secrets.X }}"), /one non-empty line/);
  stops(init(repo(NODE), "--production", "main", "--database", "supabase"), /at least one migration/);
  stops(init(repo(NODE), "--production", "main", "--production-url", "http://example.com"), /https/);
  stops(init(repo({ ...NODE, ".gitignore": ".github\n" }), "--production", "main"), /ignored by git/);
  stops(init(repo(NODE), "--production", "main", "--wat"), /wat/);
  const sub = repo({ "app/x": "" });
  stops(init(path.join(sub, "app"), "--production", "main"), /repository root/);
});
test("only the staging branch of this repository merges into production", () => {
  const dir = repo(NODE);
  ok(init(dir, "--production", "main", "--write"));
  const s = step(read(dir, CI), "Only develop may merge into main");
  const go = (EVENT, BASE_REF, HEAD_REF, HEAD_REPO) => bash(s, dir, { EVENT, BASE_REF, HEAD_REF, HEAD_REPO, GITHUB_REPOSITORY: "o/r" }).code;
  assert.equal(go("pull_request", "main", "develop", "o/r"), 0);
  assert.equal(go("pull_request", "main", "fix", "o/r"), 1);
  assert.equal(go("pull_request", "main", "develop", "fork/r"), 1);
  assert.equal(go("pull_request", "develop", "fix", "fork/r"), 0);
  assert.equal(go("push", "", "", ""), 0);
});
test("the gate passes only when every check succeeded", () => {
  const dir = repo(NODE);
  ok(init(dir, "--production", "main", "--write"));
  const s = step(read(dir, CI), "Every check succeeded");
  const go = (r) => bash(s, dir, { RESULTS: JSON.stringify(Object.fromEntries(r.map((result, i) => [`j${i}`, { result }]))) }).code;
  assert.equal(go(["success", "success"]), 0);
  for (const bad of ["failure", "cancelled", "skipped"]) assert.equal(go(["success", bad]), 1, bad);
  assert.equal(go([]), 1);
});
test("a merged migration cannot change and a new one must come last", () => {
  const dir = repo({ ...NODE, ...DB });
  ok(init(dir, "--production", "main", "--write"));
  commit(dir);
  const pr = (change) => {
    sh("git", ["checkout", "-qB", "pr", "main"], dir);
    change();
    commit(dir);
    sh("git", ["checkout", "-q", "--detach", "main"], dir);
    ok(sh("git", ["merge", "-q", "--no-ff", "-m", "m", "pr"], dir));
    return sh("node", [".github/cicd/migrations.mjs"], dir);
  };
  const m = "supabase/migrations/";
  assert.equal(pr(() => put(dir, { x: "1" })).code, 0);
  assert.equal(pr(() => put(dir, { [`${m}20260102000000_b.sql`]: "" })).code, 0);
  assert.equal(pr(() => put(dir, { [`${m}20260101000000_a.sql`]: "select 2;" })).code, 1);
  assert.equal(pr(() => fs.renameSync(path.join(dir, `${m}20260101000000_a.sql`), path.join(dir, `${m}20260103000000_a.sql`))).code, 1);
  assert.equal(pr(() => put(dir, { [`${m}20250101000000_old.sql`]: "" })).code, 1);
  assert.equal(pr(() => put(dir, { [`${m}20260101000000_same.sql`]: "" })).code, 1);
});
test("the policy finds what it should and nothing else", () => {
  const dir = repo({ ...NODE, ...DB, ".env.example": "KEY=" });
  ok(init(dir, "--production", "main", "--write"));
  commit(dir);
  const go = () => sh("node", [".github/cicd/policy.mjs"], dir);
  ok(go());
  const jwt = (role) => `${"ey" + "J"}hbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ iss: "supabase", role })).toString("base64url")}.sig`;
  const bad = {
    ".env": "A=1",
    "app/.env.production": "A=1",
    "k1": "-----BEGIN " + "RSA PRIVATE KEY-----",
    "k2": "AKIA" + "ABCDEFGHIJKLMNOP",
    "k3": "sk-" + "ant-api03-" + "a".repeat(30),
    "k4": "ghp_" + "a".repeat(36),
    "k5": jwt("service_role"),
    "k6": "GOCSPX" + "-" + "a".repeat(28),
    "supabase/migrations/wrong.sql": "",
    "supabase/migrations/20260101000000_twice.sql": "",
  };
  for (const [f, body] of Object.entries(bad)) {
    put(dir, { [f]: body });
    sh("git", ["add", "-f", f], dir);
    const r = stops(go(), /1 problem|2 problem/);
    assert.ok(r.out.includes(f), r.out);
    if (f[0] === "k") assert.ok(!r.out.includes(body), "the secret is not printed");
    sh("git", ["rm", "-qf", f], dir);
  }
  put(dir, { anon: jwt("anon") });
  sh("git", ["add", "anon"], dir);
  ok(go());
});
test("the check after a deploy waits, fails closed and keeps the bypass secret on the site", async () => {
  const seen = [];
  const sent = [];
  let states = [];
  let checks = [];
  let deployments = [];
  const serve = (fn) => new Promise((r) => { const s = http.createServer(fn).listen(0, "127.0.0.1", () => r(s)); });
  const url = (s, h = "127.0.0.1") => `http://${h}:${s.address().port}`;
  const login = await serve((q, s) => (seen.push(q.headers), s.end("login")));
  const site = await serve((q, s) => {
    if (q.url === "/slash") return s.writeHead(308, { location: "/slash/" }).end();
    if (q.url === "/locked") return s.writeHead(302, { location: url(login, "localhost") }).end();
    if (q.url === "/broken") return s.writeHead(500).end();
    if (q.url === "/loop") return s.writeHead(302, { location: "/loop" }).end();
    sent.push(q.headers);
    s.end("ok");
  });
  const api = await serve((q, s) => {
    s.setHeader("content-type", "application/json");
    const answer = (body) => s.end(JSON.stringify(body));
    if (q.url.includes("/check-runs")) return answer({ check_runs: checks });
    if (q.url.includes("/statuses")) return answer([{ state: "success", description: "" }]);
    if (q.url.includes("/deployments")) return answer(deployments);
    const state = states.length > 1 ? states.shift() : states[0];
    s.end(JSON.stringify({ statuses: state ? [{ context: "Vercel", state: state.split(":")[0], description: state.split(":")[1] ?? "Deployment has completed" }] : [] }));
  });
  const dir = repo(NODE);
  ok(init(dir, "--production", "main", "--write", "--production-url", "https://example.com", "--deploy-status", "Vercel"));
  const config = JSON.parse(read(dir, ".github/cicd/config.json"));
  const go = (st, paths) => {
    states = st;
    config.smoke.production = url(site);
    config.smoke.paths = paths;
    put(dir, { ".github/cicd/config.json": config });
    return new Promise((r) => {
      let out = "";
      const p = spawn("node", [".github/cicd/smoke.mjs"], { cwd: dir, env: { ...process.env, GITHUB_API_URL: url(api), GITHUB_REPOSITORY: "o/r", GITHUB_SHA: "abc", GITHUB_REF_NAME: "main", GITHUB_TOKEN: "t", VERCEL_BYPASS_SECRET: "s", SITE_BYPASS_HEADERS: "X-Gate: a:b\nX-Other: c", SMOKE_POLL_MS: "10", SMOKE_WAIT_MS: "300" } });
      p.stdout.on("data", (d) => (out += d));
      p.on("close", (code) => r({ code, out }));
    });
  };
  assert.doesNotMatch(ok(await go(["pending", "pending", "success"], ["/", "/slash"])).out, /warning/);
  assert.match(ok(await go(["success:Canceled by Ignored Build Step"], ["/"])).out, /::warning::The host did not deploy this commit/);
  stops(await go(["failure"], ["/"]), /did not deploy/);
  stops(await go(["pending"], ["/"]), /in time/);
  stops(await go([null], ["/"]), /in time/);
  stops(await go(["success"], ["/", "/broken"]), /answered 500/);
  stops(await go(["success"], ["/loop"]), /too many/);
  stops(await go(["success"], ["/locked"]), /redirects to/);
  assert.equal(seen.length, 0, "the login page is never requested");
  assert.partialDeepStrictEqual(sent[0], { "x-vercel-protection-bypass": "s", "x-gate": "a:b", "x-other": "c" });
  // Another host reports a check or a deployment instead of a status.
  config.smoke.statusContext = "Pages";
  const check = (status, conclusion) => (checks = [{ name: "lint", status: "completed", conclusion: "success" }, { name: "Pages", status, conclusion }]);
  check("completed", "success");
  assert.doesNotMatch(ok(await go([null], ["/"])).out, /warning/);
  check("completed", "skipped");
  assert.match(ok(await go([null], ["/"])).out, /did not deploy this commit/);
  check("completed", "timed_out");
  stops(await go([null], ["/"]), /did not deploy/);
  checks = [];
  stops(await go(["success"], ["/"]), /Waited for "Pages"; reported on this commit: Vercel/);
  deployments = [{ id: 2, environment: "Pages" }, { id: 1, environment: "Pages" }];
  ok(await go([null], ["/"]));
  config.smoke.statusContext = "none";
  assert.match(ok(await go([null], ["/"])).out, /::warning::The host does not report/);
  for (const s of [login, site, api]) s.close();
});
// Each tool as a repository would have it: the files, the options it needs, and what must come out of it.
const LOCKED = (deps, extra = {}) => ({ "package.json": { scripts: { build: "x" }, dependencies: deps, ...extra }, "package-lock.json": {} });
const TOOLS = {
  supabase: [{ ...NODE, ...DB }, [], { engine: /PostgreSQL on Supabase/, secrets: ["SUPABASE_DB_URL"], apply: /supabase@[\d.]+ db push .*--yes/, image: /pgvector/ }],
  prisma: [{ ...LOCKED({ prisma: "^7" }), "prisma/schema.prisma": 'url = env("DATABASE_URL")\ndirectUrl = env("DIRECT_URL")', "prisma/migrations/migration_lock.toml": 'provider = "mysql"', "prisma/migrations/1_a/migration.sql": "" }, [], { engine: /MySQL,/, secrets: ["DIRECT_URL"], apply: /prisma migrate deploy/, image: /mysql:/, also: /DATABASE_URL: \$\{\{ secrets\.DIRECT_URL \}\}/ }],
  "prisma 8": [{ ...LOCKED({ prisma: "^8" }), "prisma.config.ts": "connection: process.env['DATABASE_URL']!", "migrations/app/1_a/ops.json": "[]", "migrations/app/1_a/migration.json": "{}" }, [], { id: "prisma", engine: /PostgreSQL,/, secrets: ["DATABASE_URL"], apply: /prisma db migrate --yes/ }],
  drizzle: [{ ...LOCKED({ "@neondatabase/serverless": "1" }), "drizzle.config.ts": 'dialect: "postgresql", out: "./drizzle", url: process.env.NEON_URL!', "drizzle/0000_a.sql": "" }, [], { engine: /PostgreSQL on Neon/, secrets: ["NEON_URL"], apply: /drizzle-kit migrate/ }],
  "drizzle on Turso": [{ ...LOCKED({ "@libsql/client": "1" }), "drizzle.config.ts": 'dialect: "turso", url: process.env.TURSO_URL!, authToken: process.env.TURSO_AUTH_TOKEN!', "drizzle/0000_a.sql": "" }, [], { id: "drizzle", engine: /SQLite on Turso/, secrets: ["TURSO_URL", "TURSO_AUTH_TOKEN"], apply: /drizzle-kit migrate/ }],
  d1: [{ ...LOCKED({}), "wrangler.toml": '[[d1_databases]]\ndatabase_name = "shop"', "migrations/0001_a.sql": "", "drizzle.config.ts": 'dialect: "sqlite", out: "./migrations"' }, [], { engine: /Cloudflare D1/, secrets: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"], apply: /d1 migrations apply shop --remote/ }],
  alembic: [{ "requirements.txt": "alembic\npsycopg2-binary\npytest", "alembic.ini": "script_location = %(here)s/alembic", "alembic/env.py": 'os.environ["DB_DSN"]', "alembic/versions/a.py": "" }, [], { engine: /PostgreSQL,/, secrets: ["DB_DSN"], apply: /^alembic upgrade head/, also: /postgresql\+psycopg2:/ }],
  django: [{ "requirements.txt": "django\nmysqlclient", "manage.py": "", "shop/migrations/0001_initial.py": "" }, [], { engine: /MySQL,/, secrets: ["DATABASE_URL"], apply: /manage\.py migrate/ }],
  rails: [{ Gemfile: 'gem "pg"', "bin/rails": "", "config/database.yml": "  adapter: postgresql", "db/migrate/20260101000000_a.rb": "", test: "" }, ["--check", "true"], { engine: /PostgreSQL,/, secrets: ["DATABASE_URL"], apply: /db:migrate/ }],
  laravel: [{ "composer.json": { require: { php: "^8.3" } }, artisan: "", "tests/a": "", ".env.example": "DB_CONNECTION=mariadb", "database/migrations/2026_a.php": "" }, [], { engine: /MariaDB,/, secrets: ["DB_URL"], apply: /artisan migrate --force/, image: /mariadb:/ }],
  flyway: [{ "pom.xml": "org.postgresql", "src/main/resources/db/migration/V1__a.sql": "" }, [], { engine: /PostgreSQL,/, secrets: ["FLYWAY_URL"], apply: /flyway\/flyway.* migrate/ }],
  "golang-migrate": [{ "go.mod": "github.com/go-sql-driver/mysql v1", "migrations/1_a.up.sql": "", "migrations/1_a.down.sql": "" }, [], { engine: /MySQL,/, secrets: ["DATABASE_URL"], apply: /-tags mysql .* up/, also: /tcp\(127/ }],
  goose: [{ "go.mod": "github.com/jackc/pgx/v5 v5", "db/001_a.sql": "-- +goose Up" }, [], { engine: /PostgreSQL,/, secrets: ["DATABASE_URL"], apply: /goose.* up/ }],
  dbmate: [{ "Cargo.toml": "", "db/migrations/1_a.sql": "-- migrate:up" }, ["--database-engine", "postgres", "--database-image", "postgis/postgis:17-3.5"], { engine: /PostgreSQL,/, secrets: ["DATABASE_URL"], apply: /dbmate.* migrate/, image: /postgis/ }],
  custom: [{ "Makefile": "", "db/m/1.js": "" }, ["--check", "make", "--migrate", "make migrate", "--migrations", "db/m", "--database-engine", "mongodb", "--database-secret", "MONGO_URL"], { engine: /MongoDB,/, secrets: ["MONGO_URL"], apply: /^make migrate/, image: /mongo:/ }],
  "a database without a throwaway server": [{ "Makefile": "", "db/m/1.sql": "" }, ["--check", "make", "--migrate", "make migrate", "--migrations", "db/m", "--database-engine", "other"], { id: "custom", engine: /another database/, secrets: ["DATABASE_URL"], apply: /^make migrate/, untried: true }],
};
for (const [name, [files, options, want]] of Object.entries(TOOLS)) {
  test(`migrations: ${name}`, () => {
    const dir = repo(files);
    const out = ok(init(dir, "--production", "main", "--write", ...options)).out;
    assert.match(out.match(/^Database.*$/m)[0], want.engine);
    const config = JSON.parse(read(dir, ".github/cicd/config.json"));
    assert.equal(config.database, want.id ?? name);
    assert.deepEqual(config.databaseSecrets, want.secrets);
    const y = read(dir, CI);
    assert.match(step(y, "Apply pending migrations"), want.apply);
    for (const s of want.secrets) assert.ok(y.includes(`${s}: \${{ secrets.${s} }}`), s);
    assert.equal(/Apply every migration to a throwaway database/.test(y), !want.untried);
    if (want.image) assert.match(y.match(/^ +image: (.*)$/m)[1], want.image);
    if (want.also) assert.match(y, want.also);
    assert.equal(fs.existsSync(path.join(dir, ".github/cicd/prelude.sql")), name === "supabase");
    if (name !== "supabase") assert.doesNotMatch(y, /supabase/i, "nothing of another technology is left in it");
    assert.doesNotMatch(y, /%%|##if|##end|undefined|\[object/);
    // The rule for merged files knows this tool's files, and a second run changes nothing.
    commit(dir);
    ok(sh("node", [".github/cicd/policy.mjs"], dir));
    assert.doesNotMatch(ok(init(dir, "--write")).out, /^(create|update)/m);
    if (lintable) ok(sh("actionlint", [], dir));
    const rules = JSON.parse(read(dir, ".github/cicd/migrations.mjs").match(/^const MIGRATIONS = (.*);$/m)[1]);
    assert.ok(sh("git", ["ls-files"], dir).out.split("\n").some((f) => new RegExp(rules.file).test(f)), "the pattern matches the migration");
  });
}
test("languages: each is set up, checked, scanned and kept up to date", () => {
  const LANGUAGES = [
    [{ "uv.lock": "", "pyproject.toml": "pytest ruff" }, /setup-uv@/, /uv run --frozen pytest/, "python", "uv"],
    [{ "poetry.lock": "generated by Poetry 2.1.3", "pyproject.toml": 'python = "^3.12"\npytest' }, /pipx install poetry==2\.1\.3/, /poetry run pytest/, "python", "pip"],
    [{ "requirements.txt": "pytest", "requirements-dev.txt": "" }, /pip install -r requirements-dev\.txt -r requirements\.txt/, /pytest/, "python", "pip"],
    [{ "go.mod": "module x" }, /go-version-file: go\.mod/, /go test/, "go", "gomod"],
    [{ Gemfile: 'gem "rspec"', "Gemfile.lock": "RUBY VERSION\n   ruby 3.3.1p1" }, /ruby-version: "3\.3\.1"/, /bundle exec rspec/, "ruby", "bundler"],
    [{ "composer.json": { require: { php: ">=8.2" }, scripts: { test: "x" } } }, /php-version: "8\.2"/, /composer run-script test/, null, "composer"],
    [{ "build.gradle.kts": "", gradlew: "", "src/A.kt": "" }, /cache: gradle/, /\.\/gradlew build/, "java-kotlin", "gradle"],
    [{ "a.sln": "", "src/a.csproj": "<TargetFramework>net9.0</TargetFramework>", "src/a.cs": "" }, /9\.0\.x/, /dotnet test/, "csharp", "nuget"],
    [{ "Cargo.toml": "", "Cargo.lock": "" }, /cargo build --locked/, /cargo test --locked/, "rust", "cargo"],
  ];
  for (const [files, setup, check, codeql, updates] of LANGUAGES) {
    const dir = repo(files);
    ok(init(dir, "--production", "main", "--write"));
    const y = read(dir, CI);
    assert.match(y, setup);
    assert.match(y, check);
    assert.doesNotMatch(y, /npm|vercel|supabase/i);
    assert.match(read(dir, ".github/dependabot.yml"), new RegExp(`package-ecosystem: ${updates}\n`));
    const scan = ".github/workflows/cicd-security.yml";
    if (codeql) assert.match(read(dir, scan), new RegExp(`language: ${codeql}, build: ${/kotlin|^go$/.test(codeql) ? "autobuild" : "none"} `));
    if (lintable) ok(sh("actionlint", [], dir));
  }
  const both = repo({ ...NODE, "requirements.txt": "pytest" });
  ok(init(both, "--production", "main", "--write"));
  assert.match(read(both, CI), /npm run build[\s\S]*pytest/);
  assert.match(read(both, ".github/dependabot.yml"), /: npm\n[\s\S]*: pip\n/);
});
test("an unclear database stops, and one that is not covered is said out loud", () => {
  const goose = { "go.mod": "", "db/1_a.sql": "-- +goose Up" };
  stops(init(repo(goose), "--production", "main"), /kind of database is not known; pass --database-engine/);
  stops(init(repo({ ...NODE, ...DB, ...goose }), "--production", "main"), /more than one migration tool.*supabase, goose/);
  assert.match(ok(init(repo({ ...NODE, ...DB, ...goose }), "--production", "main", "--database", "supabase")).out, /on Supabase/);
  stops(init(repo(NODE), "--production", "main", "--migrate", "x"), /needs both/);
  stops(init(repo(NODE), "--production", "main", "--database", "oracle"), /must be one of/);
  const old = { ...LOCKED({ prisma: "^8" }), "prisma/migrations/migration_lock.toml": 'provider = "postgresql"', "prisma/migrations/1_a/migration.sql": "" };
  stops(init(repo(old), "--production", "main"), /@prisma\/prisma7/);
  assert.match(ok(init(repo({ ...LOCKED({ knex: "3", pg: "8" }), "knexfile.js": "" }), "--production", "main")).out, /Knex was found.*NOT checked or applied/);
  assert.match(ok(init(repo(LOCKED({ mysql2: "3" })), "--production", "main")).out, /A database is used here \(MySQL\), but no migrations/);
  assert.match(ok(init(repo({ ...goose, "go.mod": "" }), "--production", "main", "--database", "none")).out, /Database +none/);
});
test("a configuration from before other databases were known keeps working", () => {
  const dir = repo({ ...NODE, ...DB });
  ok(init(dir, "--production", "main", "--write"));
  const file = ".github/cicd/config.json";
  const { databaseSecrets, databaseOptions, ...before } = JSON.parse(read(dir, file));
  put(dir, { [file]: before });
  ok(init(dir, "--write"));
  assert.deepEqual(JSON.parse(read(dir, file)).databaseSecrets, ["SUPABASE_DB_URL"]);
  put(dir, { [file]: { ...before, database: "none" } });
  assert.match(init(dir).out, /Migrations are here \(supabase\), but the saved choice is no database/);
});
test("versions are compared as numbers", () => {
  const f = "sql/V";
  const dir = repo({ "pom.xml": "org.postgresql", [`${f}1.2__a.sql`]: "", [`${f}1.10__b.sql`]: "", "sql/R__view.sql": "" });
  ok(init(dir, "--production", "main", "--write"));
  commit(dir);
  const pr = (files) => {
    sh("git", ["checkout", "-qB", "pr", "main"], dir);
    put(dir, files);
    commit(dir);
    sh("git", ["checkout", "-q", "--detach", "main"], dir);
    ok(sh("git", ["merge", "-q", "--no-ff", "-m", "m", "pr"], dir));
    return sh("node", [".github/cicd/migrations.mjs"], dir);
  };
  ok(pr({ [`${f}1.11__c.sql`]: "" }));
  ok(pr({ [`${f}2__c.sql`]: "" }));
  ok(pr({ "sql/R__view.sql": "changed; it runs again" }));
  stops(pr({ [`${f}1.9__c.sql`]: "" }), /later version/);
  stops(pr({ [`${f}1.2__a.sql`]: "changed" }), /already merged/);
  put(dir, { "sql/v3_wrong.sql": "" });
  sh("git", ["add", "-A"], dir);
  stops(sh("node", [".github/cicd/policy.mjs"], dir), /must be named V<version>__<name>\.sql/);
});
test("github-setup plans first, creates only what is missing and stops on an unclear answer", () => {
  const dir = repo({ ...NODE, ...DB });
  ok(init(dir, "--production", "main", "--write"));
  const bin = path.join(dir, "bin");
  // A stand-in gh: answers from state.json, records every write.
  put(dir, {
    "bin/gh": `#!/usr/bin/env node
const fs=require("fs");const a=process.argv.slice(2);const m=a[2],r=a[3].replace("repos/o/r","");const st=JSON.parse(fs.readFileSync("${dir}/state.json"));
if(m!=="GET"){fs.appendFileSync("${dir}/writes",JSON.stringify([m,r,JSON.parse(fs.readFileSync(0,"utf8"))])+"\\n");process.exit(0)}
const v=st[r];if(v===undefined){console.error("gh: Not Found (HTTP 404)");process.exit(1)}if(v===403){console.error("gh: Forbidden (HTTP 403)");process.exit(1)}console.log(JSON.stringify(v));`,
  });
  fs.chmodSync(path.join(bin, "gh"), 0o755);
  const base = { "": { permissions: { admin: true }, private: false, security_and_analysis: { secret_scanning: { status: "enabled" }, secret_scanning_push_protection: { status: "enabled" } } }, "/branches/develop": {}, "/branches/main": {}, "/rulesets?per_page=100&includes_parents=false": [] };
  const merged = { ...base, "/contents/.github/workflows/cicd.yml?ref=develop": {} };
  const go = (state, ...a) => {
    put(dir, { "state.json": state, writes: "" });
    const r = sh("node", [path.join(HERE, "github-setup.mjs"), "--target", dir, "--repo", "o/r", ...a], TMP, { PATH: `${bin}:${process.env.PATH}` });
    r.writes = read(dir, "writes").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    return r;
  };
  assert.equal(ok(go(merged)).writes.length, 0);
  const before = ok(go(base, "--apply"));
  assert.match(before.out, /LATER/);
  assert.ok(!before.writes.some(([, r]) => r === "/rulesets"));
  const w = ok(go(merged, "--apply")).writes;
  assert.deepEqual(w.map(([m, r]) => `${m} ${r}`), ["POST /rulesets", "POST /rulesets", "PUT /environments/staging", "POST /environments/staging/deployment-branch-policies", "PUT /environments/production", "POST /environments/production/deployment-branch-policies"]);
  assert.deepEqual(w[5][2], { name: "main", type: "branch" });
  assert.equal(w[0][2].rules.find((r) => r.type === "required_status_checks").parameters.required_status_checks[0].context, read(dir, CI).match(/gate:\n    name: (.*)/)[1]);
  const env = { deployment_branch_policy: { custom_branch_policies: true } };
  const done = { ...merged, "/rulesets?per_page=100&includes_parents=false": [{ name: "cicd-protect-develop" }, { name: "cicd-protect-main" }] };
  for (const [e, b] of [["staging", "develop"], ["production", "main"]]) Object.assign(done, { [`/environments/${e}`]: env, [`/environments/${e}/deployment-branch-policies?per_page=100`]: { branch_policies: [{ name: b }] }, [`/environments/${e}/secrets?per_page=100`]: { secrets: [{ name: "SUPABASE_DB_URL" }] } });
  const again = ok(go(done, "--apply"));
  assert.equal(again.writes.length, 0);
  assert.match(again.out, /Nothing to create/);
  assert.equal(stops(go({ ...merged, "/environments/staging": 403 }, "--apply"), /403/).writes.length, 0);
  const patched = (extra) => ok(go({ ...merged, "": { permissions: { admin: true }, ...extra } }, "--apply")).writes.filter(([m]) => m === "PATCH").length;
  assert.equal(patched({ private: false }), 1);
  assert.equal(patched({ private: true }), 0);
  stops(go({ ...merged, "": { permissions: {} } }), /not an admin/);
  const { "/branches/main": _, ...noMain } = merged;
  stops(go(noMain), /does not exist/);
});

let failed = 0;
for (const [name, fn] of tests) {
  try {
    await fn();
    console.log(`ok    ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n${e.stack}`);
  }
}
console.log(`${tests.length - failed} of ${tests.length} passed${lintable ? "" : " (actionlint is not installed, so workflow syntax was not checked)"}`);
process.exit(failed ? 1 : 0);
