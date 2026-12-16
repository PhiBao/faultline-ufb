// Sandbox module unit tests (T08): command selection + exec classification.
// (Live E2B execution is verified by scripts/spike-sandbox.ts and the e2e run.)

import { test } from "node:test";
import assert from "node:assert/strict";
import { baselineCommand, attackCommand, classifyExec } from "../sandbox.ts";

test("baselineCommand picks the repo runner", () => {
  assert.equal(baselineCommand("vitest"), "npx vitest run --reporter=dot --coverage.enabled=false");
  assert.equal(baselineCommand("jest"), "npx jest --ci --silent");
  assert.equal(baselineCommand("node:test"), "node --test");
  assert.equal(baselineCommand(null), "npx vitest run --reporter=dot --coverage.enabled=false");
});

test("attackCommand runs one file in isolation", () => {
  assert.equal(
    attackCommand("faultline-attacks/x.faultline.test.ts", "vitest"),
    "npx vitest run faultline-attacks/x.faultline.test.ts --reporter=basic --coverage.enabled=false",
  );
  assert.equal(
    attackCommand("faultline-attacks/x.faultline.test.ts", "jest"),
    "npx jest faultline-attacks/x.faultline.test.ts",
  );
  assert.equal(
    attackCommand("faultline-attacks/x.faultline.test.ts", "node:test"),
    "node --experimental-strip-types --test faultline-attacks/x.faultline.test.ts",
  );
});

test("classifyExec: pass / fail / error", () => {
  assert.equal(classifyExec(0, "all good"), "pass");
  assert.equal(classifyExec(1, "AssertionError: expected 0 to be 1"), "fail");
  assert.equal(classifyExec(1, "FAIL faultline-attacks/x.test.ts\nAssertionError: nope"), "fail");
  // execution errors (repairable)
  assert.equal(classifyExec(1, "Error: Cannot find module '../src/x'"), "error");
  assert.equal(classifyExec(1, "SyntaxError: Unexpected token '}'"), "error");
  assert.equal(classifyExec(1, "Failed to resolve import \"../src/x\""), "error");
  assert.equal(classifyExec(1, "No test suite found in faultline-attacks/x.test.ts"), "error");
  assert.equal(classifyExec(null, "command timed out"), "error");
  assert.equal(classifyExec(1, "Unhandled Error\nError: ENOENT: no such file or directory, lstat '/x/coverage'"), "error");
});
