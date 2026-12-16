# Evidence — live runs on the deployed app

All runs below were executed by the **deployed application** (https://faultline-ufb.fly.dev) on real public GitHub PRs that the team did not author. Share pages are public and server-rendered. Recorded 2026-12-16 (UTC). Cost figures are estimates from published per-token rates; tok/s is measured from stream deltas.

## 1. Real PR with a confirmed differential failure — reverted upstream PR `honojs/hono#5199`

- **PR**: https://github.com/honojs/hono/pull/5199 ("fix(etag): resolve incorrect incremental hashing for chunked responses") — **reverted upstream** by commit `7075369`.
- **Live run**: https://faultline-ufb.fly.dev/r/run_f17ecafe2324
- **Result**: 18 attacks generated (3/3 personas: served `deepseek-v4p1-flash-1214-ultrafast` ×2 and `deepseek-v4p1-flash-1214` ×1), **9 regression attacks → 5 clustered findings**, 6 survived, 3 preexisting, 0 errored, wall 292.7s. Note: the run shows the `unresolved-baseline` label because hono's base suite has one environment-failing suite in the sandbox (145/146 test files pass; `runtime-tests/node` cannot resolve the workspace package `hono`) — labeled honestly, and every finding still requires fail-on-head + pass-on-base.
- **Findings** (each carries a failing test + crash output + repro command on the share page):
  1. `single-chunk generator receives original chunk identity` — new code passes a merged copy to the digest generator instead of the original chunk.
  2. `single-chunk view preserves byteOffset for generator` (×2)
  3. `generator error is raised before later stream error` (×2)
  4. `generator throw stops reading remaining stream chunks` (×2)
  5. `swallowed-error-second-call-sync` (×2)
- **Repro** (copyable from the finding): `git checkout <headSha> && npx vitest run <attackFile>` — fails on the PR head, passes on base.

## 2. Real PR with a confirmed differential failure — reverted upstream PR `honojs/hono#4707`

- **PR**: https://github.com/honojs/hono/pull/4707 — **reverted upstream** by commit `212c64f` ("fix(context): revert PR #4707 (#4757)").
- **Live run**: https://faultline-ufb.fly.dev/r/run_ec66c0a91434
- **Result**: finding `json-fastpath-undefined` (high, ×6 duplicates) — the new JSON fast path calls `Response.json(undefined)`, throwing `TypeError: Value is not JSON serializable`, where the base implementation returned an empty-body Response.
- **Honest note**: this run was generated with partial coverage (6 attacks; 2 personas dropped out on an earlier build before the router-fallback fix) and the finding is labeled with its origin model and crash output on the share page.

## 3. Clean verdict on a real PR — `honojs/hono#4293`

- **PR**: https://github.com/honojs/hono/pull/4293 ("fix(cookie): support lowercase priority…").
- **Live run**: https://faultline-ufb.fly.dev/r/run_f2b822eb37be
- **Result**: 18 attacks, **18 survived, 0 findings**, wall 168.0s, est. $0.031. The change widens the accepted input space intentionally; no valid-input regression exists (independently confirmed by manual review of the diff).
- **Baseline comparison**: the single-model review baseline also reports 0 findings on this pair (`eval/results/baseline-clean.json`).

## 4. Fresh open PR with the intent rule — `jshttp/cookie#300`

- **PR**: https://github.com/jshttp/cookie/pull/300 ("fix: ignore empty Domain and Path attributes in parseSetCookie") — open at run time, not authored by us.
- **Live run**: https://faultline-ufb.fly.dev/r/run_94bd53e97ed2
- **Result**: 12 attacks (partial generation: 2/3 personas — disclosed in the UI), **12 survived, 0 findings**, wall 139.2s.
- **Why this matters**: on the same PR before the `intentCheck` prompt rule, Faultline reported 3 findings that were all direct consequences of the PR's stated intent (empty-Domain behavior). After adding the intent-check requirement, those intended-change false positives disappeared while attacks still ran on adjacent behavior.

## 5. Honest failure states (not every repo is in scope)

- `sindresorhus/slugify#78` (old ava-era PR): run `run_3cd2c92abe94` → **failed with typed reason** "unsupported: this repo has no recognizable test runner (vitest / jest / node:test)".
- `jshttp/cookie#299`: run `run_b572f7d76196` → same typed unsupported error (branch without a detected runner).

## Gold-set eval (re-runnable)

See the README's gold-set table and `eval/results/` for 16 real historical bug-fix commits (15/16 reproduced; 3/3 blind reproduced; raw per-item results in `eval/results/goldset-results.json`).
