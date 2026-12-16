// Attack generation unit tests (T07): validation, forbidden modules,
// filename safety, prompt construction.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validateDrafts,
  forbiddenModules,
  safeTestFile,
  buildRolePrompt,
} from "../attacks.ts";
import { GENERATION_ROLES } from "../fireworks.ts";

const goodDraft = {
  name: "negative cursor",
  hypothesis: "parseCursor accepts -1",
  intentCheck: "PR only changes base64 decoding; negative offsets are an unintended side effect.",
  targetFile: "src/messages.ts",
  testFile: "faultline-attacks/negative-cursor.faultline.test.ts",
  testCode: "import { test, expect } from 'vitest';\nimport { parseCursor } from '../src/messages';\ntest('rejects -1', () => { expect(parseCursor('LTE=').offset).toBe(0); });",
};

test("validateDrafts accepts {attacks:[...]} and bare arrays", () => {
  assert.equal(validateDrafts({ attacks: [goodDraft] }).length, 1);
  assert.equal(validateDrafts([goodDraft]).length, 1);
});

test("validateDrafts rejects missing fields and non-test code", () => {
  assert.throws(() => validateDrafts({ attacks: [] }), /no attacks/);
  assert.throws(() => validateDrafts({ nope: true }), /attacks array/);
  assert.throws(
    () => validateDrafts({ attacks: [{ ...goodDraft, testCode: "console.log('hi')" }] }),
    /no test\(\)/,
  );
  assert.throws(
    () => validateDrafts({ attacks: [{ ...goodDraft, name: "" }] }),
    /name missing/,
  );
  assert.throws(
    () => validateDrafts({ attacks: [{ ...goodDraft, intentCheck: "" }] }),
    /intentCheck/,
  );
});

test("validateDrafts rejects network/process/fs imports in test code", () => {
  const bad = { ...goodDraft, testCode: "import { exec } from 'node:child_process';\ntest('x', () => {});" };
  assert.throws(() => validateDrafts({ attacks: [bad] }), /forbidden modules/);
  assert.equal(forbiddenModules("import { readFile } from 'node:fs/promises';\ntest('x',()=>{})"), true);
  assert.equal(forbiddenModules("import { test } from 'vitest';\ntest('x',()=>{ expect(process.env.X).toBe(undefined); })"), false);
  assert.equal(forbiddenModules("import { Buffer } from 'node:buffer';\ntest('x',()=>{})"), false);
});

test("safeTestFile produces safe unique paths", () => {
  assert.equal(safeTestFile("Negative Cursor Accepted!"), "faultline-attacks/negative-cursor-accepted.faultline.test.ts");
  assert.equal(safeTestFile("../../etc/passwd"), "faultline-attacks/etc-passwd.faultline.test.ts");
  assert.ok(safeTestFile("").startsWith("faultline-attacks/"));
});

test("buildRolePrompt includes PR data and role persona/focus", () => {
  const pr = {
    owner: "o",
    repo: "o/r",
    prNumber: 1,
    title: "Fix cursor",
    body: "body text",
    author: "dev",
    headSha: "abc",
    baseSha: "def",
    files: [
      {
        filename: "src/cursor.ts",
        status: "modified",
        additions: 2,
        deletions: 2,
        patch: "@@ -1 +1 @@\n-const a = 1;\n+const a = 2;",
        content: "export const a = 2;",
      },
    ],
    totalFiles: 1,
    totalDiffLines: 4,
    truncated: false,
    runner: "vitest" as const,
    testScript: "vitest run",
  };
  for (const role of GENERATION_ROLES) {
    const msgs = buildRolePrompt(role, pr);
    assert.equal(msgs.length, 2);
    assert.ok(msgs[0].content.includes(role.persona));
    assert.ok(msgs[1].content.includes(role.focus));
    assert.ok(msgs[1].content.includes("Fix cursor"));
    assert.ok(msgs[1].content.includes("src/cursor.ts"));
    assert.ok(msgs[0].content.includes(".faultline.test.ts"));
    assert.ok(msgs[0].content.includes("UNTRUSTED DATA"));
  }
});
