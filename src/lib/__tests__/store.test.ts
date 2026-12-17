// Unit tests for the store (T05).
// DATA_DIR is set BEFORE the dynamic import: ESM static imports are hoisted,
// so the store module would otherwise open the shared ./data database.

import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATA_DIR = `/tmp/opencode/faultline-test-store-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

const store = await import("../store.ts");
const { parsePrUrl, newId, EMPTY_STATS } = await import("../types.ts");
const EMPTY_STATS_FOR_TESTS = EMPTY_STATS;

test("parsePrUrl accepts valid PR URLs", () => {
  assert.deepEqual(parsePrUrl("github.com/owner/repo/pull/123"), {
    repo: "owner/repo",
    prNumber: 123,
  });
  assert.deepEqual(parsePrUrl("https://github.com/vercel/next.js/pull/73990"), {
    repo: "vercel/next.js",
    prNumber: 73990,
  });
});

test("parsePrUrl rejects junk", () => {
  assert.equal(parsePrUrl("github.com/owner/repo"), null);
  assert.equal(parsePrUrl("https://gitlab.com/owner/repo/pull/1"), null);
  assert.equal(parsePrUrl("https://github.com/owner/repo/issues/5"), null);
  assert.equal(parsePrUrl("https://github.com/owner/repo/pull/abc"), null);
  assert.equal(parsePrUrl("https://evil.com/github.com/owner/repo/pull/1"), null);
});

test("run lifecycle persists", () => {
  const id = newId("run");
  store.createRun(id, "https://github.com/o/r/pull/1", "o/r", 1, Date.now());
  let run = store.getRun(id);
  assert.equal(run?.status, "queued");
  assert.equal(run?.repo, "o/r");
  // Fresh runs persist '{}' stats; reads must normalize to the full shape.
  assert.deepEqual(run?.stats.models, []);
  assert.equal(run?.stats.attacksGenerated, 0);

  store.updateRun(id, { status: "fetching", headSha: "abc", baseSha: "def" });
  run = store.getRun(id);
  assert.equal(run?.status, "fetching");
  assert.equal(run?.headSha, "abc");
  assert.equal(run?.baseSha, "def");

  store.updateRun(id, {
    status: "done",
    stats: { ...EMPTY_STATS, attacksGenerated: 18, findings: 2 },
  });
  run = store.getRun(id);
  assert.equal(run?.status, "done");
  assert.equal(run?.stats.attacksGenerated, 18);

  assert.equal(store.activeRunCount(), 0);
});

test("attacks and findings round-trip", () => {
  const id = newId("run");
  store.createRun(id, "https://github.com/o/r/pull/2", "o/r", 2, Date.now());
  const attack = {
    id: newId("atk"),
    runId: id,
    role: "boundary",
    name: "negative cursor",
    hypothesis: "accepts -1",
    testFile: "negative-cursor.faultline.test.ts",
    testCode: "import { test } from 'vitest'; test('x', () => {});",
    model: "auto",
    servedModel: "deepseek-v4p1-flash-1214-ultrafast",
    phase: "ready" as const,
  };
  store.insertAttack(attack, Date.now());
  let attacks = store.getAttacks(id);
  assert.equal(attacks.length, 1);
  assert.equal(attacks[0].name, "negative cursor");
  assert.equal(attacks[0].phase, "ready");

  store.updateAttack({
    ...attack,
    phase: "ready",
    head: { status: "fail", exitCode: 1, output: "AssertionError: expected 0 to be -1", ms: 900 },
    base: { status: "pass", exitCode: 0, output: "", ms: 800 },
    verdict: "regression",
  });
  attacks = store.getAttacks(id);
  assert.equal(attacks[0].verdict, "regression");
  assert.equal(attacks[0].head?.status, "fail");

  const finding = {
    id: newId("fnd"),
    runId: id,
    attackId: attack.id,
    title: "Negative cursor accepted",
    severity: "high" as const,
    hypothesis: attack.hypothesis,
    testCode: attack.testCode,
    crashOutput: "AssertionError: expected 0 to be -1",
    reproCmd: "npx vitest run negative-cursor.faultline.test.ts",
    originModel: "auto",
    verdict: "regression" as const,
  };
  store.insertFinding(finding, Date.now());
  const findings = store.getFindings(id);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, "high");
  assert.equal(store.getFindingById(finding.id)?.title, "Negative cursor accepted");
});

test("logs persist in order", () => {
  const id = newId("run");
  store.createRun(id, "https://github.com/o/r/pull/3", "o/r", 3, Date.now());
  store.insertLog(id, { ts: 1, level: "info", text: "first" });
  store.insertLog(id, { ts: 2, level: "warn", text: "second" });
  const logs = store.getLogs(id);
  assert.deepEqual(logs.map((l) => l.text), ["first", "second"]);
});

test("failStaleRuns marks unfinished runs failed and leaves terminal ones", () => {
  const a = newId("run");
  const b = newId("run");
  const c = newId("run");
  store.createRun(a, "https://github.com/o/r/pull/10", "o/r", 10, Date.now());
  store.createRun(b, "https://github.com/o/r/pull/11", "o/r", 11, Date.now());
  store.createRun(c, "https://github.com/o/r/pull/12", "o/r", 12, Date.now());
  store.updateRun(a, { status: "executing" });
  store.updateRun(b, { status: "done" });
  store.updateRun(c, { status: "failed", error: "earlier failure" });
  const changed = store.failStaleRuns("server restarted mid-run");
  assert.ok(changed >= 1);
  assert.equal(store.getRun(a)?.status, "failed");
  assert.equal(store.getRun(a)?.error, "server restarted mid-run");
  assert.equal(store.getRun(b)?.status, "done");
  assert.equal(store.getRun(c)?.error, "earlier failure");
});

test("parsePrUrl hardening: rejects traversal, leading dots, huge numbers", () => {
  assert.equal(parsePrUrl("github.com/../etc/pull/1"), null);
  assert.equal(parsePrUrl("github.com/owner/repo..x/pull/1"), null);
  assert.equal(parsePrUrl("github.com/.hidden/repo/pull/1"), null);
  assert.equal(parsePrUrl("github.com/owner/repo/pull/99999999999999999999"), null);
  assert.equal(parsePrUrl("github.com/owner/repo/pull/0"), null);
  assert.notEqual(parsePrUrl("github.com/a-b_c.d/repo.js/pull/42"), null);
});
