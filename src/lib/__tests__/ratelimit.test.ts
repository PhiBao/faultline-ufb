// Rate limiter tests (T05). The store-backed global counter is exercised in
// store.test.ts; here we test per-IP slots and SSE caps.

import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATA_DIR = `/tmp/opencode/faultline-test-rl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

const { tryAcquireRunSlot, releaseRunSlot, tryAcquireSse, releaseSse, registerActiveCounter } = await import("../ratelimit.ts");

test("per-IP active run cap", () => {
  const ip = "10.0.0.1";
  assert.equal(tryAcquireRunSlot(ip).ok, true);
  assert.equal(tryAcquireRunSlot(ip).ok, true);
  const third = tryAcquireRunSlot(ip);
  assert.equal(third.ok, false);
  assert.ok(third.reason?.includes("per visitor"));
  releaseRunSlot(ip);
  assert.equal(tryAcquireRunSlot(ip).ok, true);
  releaseRunSlot(ip);
  releaseRunSlot(ip);
});

test("different IPs are independent", () => {
  assert.equal(tryAcquireRunSlot("10.0.0.2").ok, true);
  assert.equal(tryAcquireRunSlot("10.0.0.3").ok, true);
  releaseRunSlot("10.0.0.2");
  releaseRunSlot("10.0.0.3");
});

test("SSE client cap", () => {
  // cap is 20; exercise acquire/release symmetry
  let held = 0;
  for (let i = 0; i < 20; i++) {
    if (tryAcquireSse()) held++;
  }
  assert.equal(held, 20);
  assert.equal(tryAcquireSse(), false);
  releaseSse();
  assert.equal(tryAcquireSse(), true);
  releaseSse();
});

test("global active cap from store counter refuses new runs", () => {
  let active = 4; // MAX_CONCURRENT_RUNS default
  registerActiveCounter(() => active);
  const r = tryAcquireRunSlot("10.9.9.9");
  assert.equal(r.ok, false);
  assert.ok(r.reason?.includes("server busy"));
  active = 1;
  assert.equal(tryAcquireRunSlot("10.9.9.9").ok, true);
  releaseRunSlot("10.9.9.9");
  registerActiveCounter(() => 0);
});
