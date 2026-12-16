// GitHub ingest unit tests (T06): truncation policy + runner detection.

import { test } from "node:test";
import assert from "node:assert/strict";
import { selectChangedFiles, detectRunnerFromPackageJson } from "../github.ts";

test("selectChangedFiles keeps largest files under caps", () => {
  const files = [
    { filename: "small.ts", additions: 5, deletions: 0 },
    { filename: "huge.ts", additions: 800, deletions: 100 },
    { filename: "medium.ts", additions: 200, deletions: 50 },
    { filename: "tiny.ts", additions: 1, deletions: 0 },
  ];
  const kept = selectChangedFiles(files, 30, 1500);
  assert.deepEqual(
    kept.map((f) => f.filename),
    ["huge.ts", "medium.ts", "small.ts", "tiny.ts"],
  );
});

test("selectChangedFiles truncates by line cap", () => {
  const files = [
    { filename: "a.ts", additions: 600, deletions: 0 },
    { filename: "b.ts", additions: 600, deletions: 0 },
    { filename: "c.ts", additions: 600, deletions: 0 },
  ];
  const kept = selectChangedFiles(files, 30, 1500);
  assert.equal(kept.length, 2); // 1200 lines kept; third would exceed 1500
});

test("selectChangedFiles truncates by file cap", () => {
  const files = Array.from({ length: 40 }, (_, i) => ({
    filename: `f${i}.ts`,
    additions: 1,
    deletions: 0,
  }));
  const kept = selectChangedFiles(files, 30, 1500);
  assert.equal(kept.length, 30);
});

test("detectRunnerFromPackageJson: vitest / jest / node:test / none", () => {
  assert.deepEqual(
    detectRunnerFromPackageJson(JSON.stringify({ devDependencies: { vitest: "^2" }, scripts: { test: "vitest run" } })),
    { runner: "vitest", testScript: "vitest run" },
  );
  assert.deepEqual(
    detectRunnerFromPackageJson(JSON.stringify({ devDependencies: { jest: "^29" }, scripts: { test: "jest" } })),
    { runner: "jest", testScript: "jest" },
  );
  assert.deepEqual(
    detectRunnerFromPackageJson(JSON.stringify({ scripts: { test: "node --test" } })),
    { runner: "node:test", testScript: "node --test" },
  );
  assert.deepEqual(
    detectRunnerFromPackageJson(JSON.stringify({ devDependencies: { "better-node-test": "^1" }, scripts: { test: "bnt" } })),
    { runner: "node:test", testScript: "bnt" },
  );
  assert.deepEqual(detectRunnerFromPackageJson(JSON.stringify({ scripts: { test: "echo nope" } })), {
    runner: null,
    testScript: "echo nope",
  });
  assert.deepEqual(detectRunnerFromPackageJson("not json"), { runner: null, testScript: null });
  assert.deepEqual(detectRunnerFromPackageJson(null), { runner: null, testScript: null });
});
