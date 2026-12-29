// The old tests a Step changes on purpose. An old test (one an earlier feature or Step wrote) may change in what it checks for
// one reason only: a Decision of the spec contradicts it. Two ways lead there:
//   - the spec says so up front: the Step's `Retires` field (spec.ts), and the test author does it before any code;
//   - the spec missed it: a test fails, the diagnosis (diagnose.ts) finds the Decision, and the conveyor records the change here.
// The record `.run-logs/<slug>/old-tests-<N>.json` keeps each change and the files as they were, so a review that rejects one can
// have the file put back. Its files count as the Step's own: the gate, the commit and `discard` all read them from here.

import fs from "node:fs";
import path from "node:path";
import { readJson, runDir, writeFileDeep } from "./lib";
import type { TestChange } from "./testChecks";

export type OldTestChange = TestChange & { file: string; decision: string; why: string };
/** `before` holds each touched file's text (null: it was not there). `rejected`: a review refused the changes, so the Step makes no more. */
export type OldTests = { changes: OldTestChange[]; before: Record<string, string | null>; rejected?: boolean };

const recordPath = (slug: string, step: number): string => path.join(runDir(slug), `old-tests-${step}.json`);

export const readOldTests = (slug: string, step: number): OldTests => readJson<OldTests>(recordPath(slug, step)) ?? { changes: [], before: {} };

export function writeOldTests(slug: string, step: number, record: OldTests): void {
  writeFileDeep(recordPath(slug, step), JSON.stringify(record, null, 2) + "\n");
}

/** Every file the recorded changes touched (the test files, and a support file a repair needed). */
export const oldTestFiles = (slug: string, step: number): string[] => Object.keys(readOldTests(slug, step).before);

/** An e2e path the conveyor may put on a command line. */
export const isE2ePath = (p: string): boolean => /^e2e\/[A-Za-z0-9_./-]+\.ts$/.test(p) && !p.split("/").includes("..");

/** Whether the spec holds the Decision a diagnosis or a Step cites: its id (`D4`) as a Decision, or its words. */
export function citesDecision(spec: string, cited: string): boolean {
  const id = /^\W*(D-?\d+)\b/i.exec(cited)?.[1];
  if (id !== undefined) return new RegExp(`^\\s*(?:[-*|]\\s*)+\\**${id}\\b`, "im").test(spec);
  const plain = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const words = plain(cited);
  return words.length >= 12 && plain(spec).includes(words);
}
