// Managed by ci-cd-blueprint. After a push: wait until the host reports this commit deployed, then request the pages.
// Read-only. The headers that let a check through a login wall are sent to the site's own host only.
import fs from "node:fs";

const config = JSON.parse(fs.readFileSync(".github/cicd/config.json", "utf8"));
const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_REF_NAME, GITHUB_TOKEN, SITE_BYPASS_HEADERS, VERCEL_BYPASS_SECRET } = process.env;
const POLL_MS = Number(process.env.SMOKE_POLL_MS ?? 15000);
const WAIT_MS = Number(process.env.SMOKE_WAIT_MS ?? 15 * 60 * 1000);
const site = GITHUB_REF_NAME === config.production ? config.smoke.production : config.smoke.staging;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (message) => {
  console.log(`::error::${message}`);
  process.exit(1);
};
if (!site) fail(`No address is configured for ${GITHUB_REF_NAME}.`);

async function github(route) {
  const res = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}${route}`, {
    headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return res.json();
}
// Hosts report a deploy in one of three ways. Each is read as { name, state, description }.
const CHECK_STATES = { success: "success", neutral: "skipped", skipped: "skipped" };
const DEPLOY_STATES = { success: "success", inactive: "success", failure: "failure", error: "failure" };
const SOURCES = [
  async () => (await github(`/commits/${GITHUB_SHA}/status?per_page=100`)).statuses.map((s) => ({ name: s.context, state: s.state === "error" ? "failure" : s.state, description: s.description ?? "" })),
  async () => (await github(`/commits/${GITHUB_SHA}/check-runs?per_page=100`)).check_runs.map((c) => ({ name: c.name, state: c.status === "completed" ? CHECK_STATES[c.conclusion] ?? "failure" : "pending", description: c.output?.title ?? "" })),
  async (wanted) => {
    const newest = new Map();
    for (const d of await github(`/deployments?sha=${GITHUB_SHA}&per_page=100`)) if (!newest.has(d.environment)) newest.set(d.environment, d);
    return Promise.all([...newest].map(async ([name, d]) => {
      const last = name === wanted ? (await github(`/deployments/${d.id}/statuses?per_page=1`))[0] : null;
      return { name, state: DEPLOY_STATES[last?.state] ?? "pending", description: last?.description ?? "" };
    }));
  },
];

const wanted = config.smoke.statusContext;
const deadline = Date.now() + WAIT_MS;
if (wanted === "none") console.log("::warning::The host does not report its deploys to GitHub, so the pages below may still be from an earlier commit.");
else for (;;) {
  let found;
  let state = "not reported yet";
  const seen = new Set();
  for (const read of SOURCES) {
    try {
      const reports = await read(wanted);
      for (const r of reports) seen.add(r.name);
      found ??= reports.find((r) => r.name === wanted);
    } catch (e) {
      state = `GitHub could not be read (${e.message})`;
    }
    if (found) break;
  }
  state = found?.state ?? state;
  console.log(`${wanted}: ${state}`);
  if (state === "success" || state === "skipped") {
    // Some hosts report success when they skip a commit (Vercel: "Canceled by Ignored Build Step").
    if (state === "skipped" || /cancel|ignored|skipped/i.test(found.description)) console.log(`::warning::The host did not deploy this commit (${found.description || state}). The pages below are from an earlier one.`);
    break;
  }
  if (state === "failure") fail("The host reports that this commit did not deploy.");
  if (Date.now() >= deadline) fail(`The host did not report a finished deploy of this commit in time (last: ${state}). Waited for "${wanted}"; reported on this commit: ${[...seen].join(", ") || "nothing"}.`);
  await sleep(POLL_MS);
}

// SITE_BYPASS_HEADERS holds one "Name: value" on each line, for whatever protects the site.
const bypass = Object.fromEntries((SITE_BYPASS_HEADERS ?? "").split(/\r?\n/).filter((l) => l.includes(":")).map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
if (VERCEL_BYPASS_SECRET) bypass["x-vercel-protection-bypass"] = VERCEL_BYPASS_SECRET;

const bare = (host) => host.replace(/^www\./, "");
async function check(path) {
  let url = new URL(path, site);
  const home = bare(url.host);
  for (let hop = 0; hop < 6; hop++) {
    const res = await fetch(url, { headers: bypass, redirect: "manual", signal: AbortSignal.timeout(30000) });
    await res.arrayBuffer();
    if (res.status < 300 || res.status >= 400) return res.ok ? null : `answered ${res.status}`;
    const next = new URL(res.headers.get("location") ?? "", url);
    // Following a login redirect to another site would end in a 200 that says nothing about this one.
    if (bare(next.host) !== home) return `redirects to ${next.host}; if that is a login page, set a bypass secret (blueprints/ci-cd/README.md, step 6)`;
    if (url.protocol === "https:" && next.protocol !== "https:") return "redirects to an address that is not https";
    url = next;
  }
  return "redirects too many times";
}

let bad = 0;
for (const path of config.smoke.paths) {
  let problem = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    problem = await check(path).catch((e) => e.cause?.message ?? e.message);
    if (!problem) break;
    if (attempt < 3) await sleep(POLL_MS);
  }
  console.log(problem ? `::error::${path} ${problem}` : `OK ${path}`);
  if (problem) bad++;
}
process.exit(bad ? 1 : 0);
