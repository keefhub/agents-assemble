// Every stop token the conveyor and the factory-orchestrator agent may use. `stop` and every command that writes a
// stop refuse a token that is not here, and e2e/factory-stop.spec.ts checks that docs/factory/conveyor.md (§ Stops)
// and agents/factory-orchestrator.md (§ Stops) name exactly these tokens. A new token is added here first.

/** The tokens of a stop, with who writes it and when. */
export const STOPS: Record<string, string> = {
  // the orchestrator agent, before any work
  "dirty-tree": "before any work: the tree has changes that belong to neither the unfinished step nor the factory's own files (`check-tree`)",
  "environment-not-ready": "before any work: `npm ci`, `npx next typegen` or the Playwright browser install failed",
  "spec-blocked": "the spec writer reported BLOCKED (the story cannot be specified without a decision no spec revision can settle); written by `revise`, or by the agent in the spec stage",
  // `revise`
  "revisions-exhausted": "`revise`: two rule revisions already committed and no plan correction could answer (none left, or the writer needed a rule change)",
  // `thermos-fix`
  "thermos-fix-refused": "`thermos-fix`: the spec writer reported BLOCKED or its spec was not the one new Step (undone)",
  // `complete`
  "completion-e2e-failed": "`complete --verify`: the build, the feature's own e2e spec or an older spec the slice can break fails",
  "feature-review-failed": "`complete --verify`: the feature reviewer rejected the slice",
  "push-rejected": "the plain `git push` after the last commit was rejected",
  // /agentic-run, outside the conveyor's own commands
  "acceptance-failed": "`/agentic-accept` reported STOP: the intent's definition of done is not met",
  "thermos-failed": "the thermos stage of `/agentic-run` ended `Result: stop` with an open blocking finding",
  "needs-owner-decision": "a stop no pre-approved intent decision settles (a dependency, a setting, an outside service, a human-only item)",
  // `design`
  "design-failed": "`design`: the designer was blocked, or the lint, the review or the design tests still failed after the second attempt",
  "design-incomplete": "`design --check-complete`: a path the design adds is missing, or the design's boundary tests fail",
  // `step` (and the commands it chains)
  "narrows-done": "`step`: a decision in the story or spec narrows the intent's definition of done (§6); only the owner can drop part of it",
  "narrows-malformed": "`step`: a `[auto: narrows …]` tag in the story or spec is malformed",
  "worker-blocked": "a worker reported BLOCKED: it cannot do its task as the spec, its brief or its rules stand",
  "test-update-failed": "`send`: the test author's change to locked or old tests was not acceptable (a test skipped or left without an assertion, an old test changed with no Decision cited, a file that is no test) and was put back",
  "retired-test-unchanged": "`red`: an old test the Step's Retires names still has its old title",
  "risk-review-failed": "the risk reviewer rejected the work",
  "review-incomplete": "a risk or feature review came back without listing the conveyor's input brief and every part file in `read` (it did not see the whole diff)",
  "station-fault": "a worker gave no usable answer (non-zero exit, timeout, error answer or an answer that does not match the report schema)",
  "report-unreadable": "a worker's report file could not be read",
  "gate-unreadable": "the gate's verdict file could not be read",
  "build-failed": "`red`, or `step` before the test author, could not build first",
  "tests-pass-before-code": "`red`: a locked test passes before any code",
  "tests-do-not-typecheck": "`red`: a test file the step added or changed has a type error ",
  "regression-tag-misused": "`red`: a test titled `[regression]` in a Step that is not a fix Step (the heading names no `thermos fix (` or `completion fix`)",
  "red-not-proven": "`red`: no proof that the tests run and fail",
  "gate-output-unreadable": "`gate`: `check:task` printed no verdict",
  "tree-changed-during-gate": "`gate`: the tree moved while the check ran",
  "mech-fail": "`gate`: the mechanical check failed",
  "packet-failed": "`step:packet` failed",
  "git-add-failed": "`commit` or `design`: `git add` failed",
  "git-commit-failed": "`commit`, `close`, `revise`, `complete` or `design`: `git commit` failed",
  "push-failed": "`commit`, `close`, `revise`, `complete` or `design`: the push failed",
  "lock-not-taken": "the lock could not be taken",
  "event-invalid": "an event did not match its schema (a conveyor bug)",
  "step-failed": "any other failure of a chained command (the reason is in the detail)",
};

/** `refused-<token>`: a refusal of a chained command after a worker had run (the token is the refusal's own). */
export const REFUSED_PREFIX = "refused-";

export const STOP_TOKENS = Object.keys(STOPS);

const SHAPE = /^[a-z0-9][a-z0-9-]*$/;

export const isKnownStop = (token: string): boolean => SHAPE.test(token) && (Object.hasOwn(STOPS, token) || (token.startsWith(REFUSED_PREFIX) && token.length > REFUSED_PREFIX.length));

/** The stop token of a failed chained command's reason (its first word): itself when known, else `step-failed`. */
export function stopTokenFor(reason: string): string {
  const word = reason.split(" ")[0].toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+/, "");
  return isKnownStop(word) ? word : "step-failed";
}
