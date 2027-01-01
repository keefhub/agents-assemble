// What may leave this machine: the lines of a run's own text that are safe in a pull request body or a committed event.

// A pull request body is read by people and kept: only what names the failure. No gate or test output, no environment value.
const FAIL_LINE = /^\s*(?:FAIL\b|NOT PROVEN\b|PASSES before the code\b|REFUSED\b|MECH: FAIL|[\u2718\u00d7\u2717] |\d+\) )/;
const ENV_LIKE = /\b[A-Z][A-Z0-9_]{2,}=\S|stand-in:|:\/\/|\/tmp\/|\/home\/|\/root\//;
// A secret's shape: a long token-like run (a key, a JWT segment, a hash), `KEY: "value"` or a quoted JSON pair under a secret-sounding name, a bearer value.
const SECRET_LIKE = /[A-Za-z0-9_-]{24,}|["']?[\w-]*(?:key|token|secret|passw|credential|auth)[\w-]*["']?\s*[:=]\s*["'][^"']+["']|\bbearer\s+\S{8,}/i;

/** The failing lines of a detail text: at most 10, each cut at 200 characters, none that looks like an environment value, a secret or a path outside the repo. */
export function failLines(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    if (!FAIL_LINE.test(line) || ENV_LIKE.test(line) || SECRET_LIKE.test(line) || out.includes(line.slice(0, 200))) continue;
    out.push(line.slice(0, 200));
    if (out.length === 10) break;
  }
  return out;
}

/** One line of a worker's own reason (a BLOCKED or FAIL report's summary) for an event's detail: the first line, cut at
 *  160 characters, or null when it looks like an environment value, a secret or a path outside the repo. */
export function eventWhy(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const line = text.trim().split("\n")[0].trimEnd().slice(0, 160);
  if (line === "" || ENV_LIKE.test(line) || SECRET_LIKE.test(line)) return null;
  return line;
}
