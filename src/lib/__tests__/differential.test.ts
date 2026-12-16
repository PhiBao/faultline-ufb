// Differential verdict engine tests (T09): exhaustive verdict matrix,
// severity heuristic, repro command, crash trimming, stats rollup.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyAttack,
  severityFor,
  buildReproCmd,
  trimCrashOutput,
  makeFinding,
  rollupStats,
  crashSignature,
  clusterRegressions,
  summarizeBaseline,
} from "../differential.ts";
import type { Attack, ExecResult } from "../types.ts";

const pass = (): ExecResult => ({ status: "pass", exitCode: 0, output: "", ms: 100 });
const fail = (output = "AssertionError: expected 0 to be -1"): ExecResult => ({
  status: "fail",
  exitCode: 1,
  output,
  ms: 120,
});
const err = (output = "SyntaxError: Unexpected token"): ExecResult => ({
  status: "error",
  exitCode: null,
  output,
  ms: 50,
});

test("verdict matrix: the four outcomes", () => {
  assert.equal(classifyAttack(fail(), pass()), "regression");
  assert.equal(classifyAttack(fail(), fail()), "preexisting");
  assert.equal(classifyAttack(pass(), pass()), "survived");
  assert.equal(classifyAttack(pass(), fail()), "survived"); // base broken, PR fixes it
  assert.equal(classifyAttack(err(), pass()), "errored");
  assert.equal(classifyAttack(err(), err()), "errored");
  assert.equal(classifyAttack(fail(), err()), "errored");
});

test("severity heuristic", () => {
  assert.equal(severityFor(fail("TypeError: Cannot read properties of undefined")), "high");
  assert.equal(severityFor(fail("ReferenceError: foo is not defined")), "high");
  assert.equal(severityFor(fail("AssertionError: expected 0 to be -1")), "medium");
  assert.equal(severityFor(fail("Test failed")), "low");
  assert.equal(severityFor(pass()), "low");
});

test("repro command per runner", () => {
  assert.equal(
    buildReproCmd("abc123", "faultline-attacks/x.faultline.test.ts", "vitest"),
    "git checkout abc123 && npx vitest run faultline-attacks/x.faultline.test.ts",
  );
  assert.equal(
    buildReproCmd("abc123", "faultline-attacks/x.faultline.test.ts", "jest"),
    "git checkout abc123 && npx jest faultline-attacks/x.faultline.test.ts",
  );
  assert.equal(
    buildReproCmd("abc123", "faultline-attacks/x.faultline.test.ts", "node:test"),
    "git checkout abc123 && node --test faultline-attacks/x.faultline.test.ts",
  );
  assert.equal(
    buildReproCmd("abc123", "faultline-attacks/x.faultline.test.ts", null),
    "git checkout abc123 && npx vitest run faultline-attacks/x.faultline.test.ts",
  );
});

test("trimCrashOutput strips ANSI and keeps the tail", () => {
  const ansi = "\x1b[31mFAIL\x1b[0m src/x.test.ts\nAssertionError: nope";
  assert.equal(trimCrashOutput(ansi), "FAIL src/x.test.ts\nAssertionError: nope");
  const long = "A".repeat(5000) + "TAIL";
  const trimmed = trimCrashOutput(long, 100);
  assert.ok(trimmed.includes("TAIL"));
  assert.ok(trimmed.includes("trimmed"));
  assert.ok(trimmed.length < 200);
});

function mkAttack(over: Partial<Attack>): Attack {
  return {
    id: "atk_1",
    runId: "run_1",
    role: "boundary",
    name: "negative cursor accepted",
    hypothesis: "parseCursor accepts -1",
    testFile: "faultline-attacks/negative-cursor.faultline.test.ts",
    testCode: "test('x', () => {})",
    model: "auto",
    servedModel: "deepseek-v4p1-flash-1214-ultrafast",
    phase: "ready",
    ...over,
  };
}

test("makeFinding builds the crash card from a regression attack", () => {
  const a = mkAttack({ head: fail(), base: pass(), verdict: "regression" });
  const f = makeFinding("run_1", "deadbeef", a, "vitest", false);
  assert.equal(f.title, "negative cursor accepted");
  assert.equal(f.severity, "medium");
  assert.equal(f.originModel, "deepseek-v4p1-flash-1214-ultrafast");
  assert.equal(
    f.reproCmd,
    "git checkout deadbeef && npx vitest run faultline-attacks/negative-cursor.faultline.test.ts",
  );
  assert.equal(f.unresolvedBaseline, undefined);
  const flagged = makeFinding("run_1", "deadbeef", a, "vitest", true);
  assert.equal(flagged.unresolvedBaseline, true);
});

test("rollupStats counts every verdict honestly", () => {
  const attacks = [
    mkAttack({ id: "a1", head: fail(), base: pass(), verdict: "regression" }),
    mkAttack({ id: "a2", head: fail(), base: pass(), verdict: "regression" }),
    mkAttack({ id: "a3", head: pass(), base: pass(), verdict: "survived" }),
    mkAttack({ id: "a4", head: fail(), base: fail(), verdict: "preexisting" }),
    mkAttack({ id: "a5", head: err(), base: pass(), verdict: "errored" }),
    mkAttack({ id: "a6" }), // not run (no results)
  ];
  const stats = rollupStats(attacks, {
    attacksGenerated: 6,
    wallMs: 1000,
    tokensIn: 10,
    tokensOut: 20,
    estCostUsd: 0.01,
    models: [],
  });
  assert.equal(stats.attacksRun, 5);
  assert.equal(stats.findings, 2);
  assert.equal(stats.survivors, 1);
  assert.equal(stats.preexisting, 1);
  assert.equal(stats.errored, 1);
  assert.equal(stats.attacksGenerated, 6);
});

test("crashSignature collapses values, paths, and line numbers", () => {
  const a = crashSignature("× test one 9ms\n→ opt.priority.charAt is not a function\n❯ src/utils/x.test.ts:12:5");
  const b = crashSignature("× test two 4ms\n→ opt.priority.charAt is not a function\n❯ src/utils/y.test.ts:88:1");
  assert.equal(a, b);
  const c = crashSignature("AssertionError: expected 'a=b; Priority=LOW' to be 'a=b; Priority=lOW'");
  const d = crashSignature("AssertionError: expected 'x=1; Priority=High' to be 'x=1; Priority=high'");
  assert.equal(c, d);
  assert.notEqual(a, c);
});

test("clusterRegressions groups duplicates and keeps the first", () => {
  const attacks = [
    mkAttack({ id: "a1", head: fail("→ opt.priority.charAt is not a function"), base: pass(), verdict: "regression", targetFile: "src/x.ts" }),
    mkAttack({ id: "a2", head: fail("→ opt.priority.charAt is not a function"), base: pass(), verdict: "regression", targetFile: "src/x.ts" }),
    mkAttack({ id: "a3", head: fail("AssertionError: expected 'A' to be 'B'"), base: pass(), verdict: "regression", targetFile: "src/x.ts" }),
    mkAttack({ id: "a4", head: pass(), base: pass(), verdict: "survived" }),
  ];
  const clusters = clusterRegressions(attacks);
  assert.equal(clusters.length, 2);
  assert.equal(clusters[0].representative.id, "a1");
  assert.equal(clusters[0].duplicates, 2);
  assert.equal(clusters[1].duplicates, 1);
});

test("summarizeBaseline parses vitest and node:test summaries", () => {
  assert.equal(
    summarizeBaseline(" Test Files  1 failed | 145 passed (146)\n Tests ..."),
    "145/146 test files passed (1 failed)",
  );
  assert.equal(
    summarizeBaseline("\x1b[32m Test Files \x1b[39m 146 passed (146)"),
    "146/146 test files passed",
  );
  assert.equal(summarizeBaseline("# tests 96\n# pass 95\n# fail 1"), "95 passed, 1 failed");
  assert.equal(summarizeBaseline("something else"), "");
});
