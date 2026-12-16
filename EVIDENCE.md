# Evidence — live runs on the deployed app

All runs below were executed by the **deployed application** (https://faultline-ufb.fly.dev) on real public GitHub PRs that the team did not author. Share pages are public, server-rendered, and persist in the Fly volume. Recorded 2026-12-16 (UTC). Cost figures are estimates from published per-token rates (tracked against the served model); tok/s is measured from stream deltas.

> **Honest note on variance.** LLM attack generation is stochastic: the same PR can yield 0–5 findings across runs depending on which personas land on which route and which hypotheses they choose. The product only ever reports executed differential failures (`fail(head) + pass(base)`), so every finding below is a real reproducible test failure — but coverage varies run to run. The gold-set eval measures reproduction rate across 16 real historical bugs; the runs below are single live samples.

## 1. Real PR with confirmed differential failures — reverted upstream PR `honojs/hono#5199`

- **PR**: https://github.com/honojs/hono/pull/5199 ("fix(etag): resolve incorrect incremental hashing for chunked responses") — **reverted upstream** by commit `7075369`.
- **Live run (24 attacks)**: https://faultline-ufb.fly.dev/r/run_8b7da46073ef — 24 attacks generated (4 personas), **3 clustered findings**, wall 121s, est. $0.029.
  - `generator-invoked-once-per-stream` — the new digest path invokes the generator once per stream instead of per chunk (behavior change on valid generators).
  - `generator-error-propagates-before-stream-drained` — error ordering changed.
  - `single-chunk-stream-generator-input-identity` — the generator receives a merged copy instead of the original chunk.
- **Earlier live run (18 attacks, 5 clustered findings)**: https://faultline-ufb.fly.dev/r/run_f17ecafe2324 (9 regression attacks → 5 root causes, 6 survived, 3 preexisting; wall 292.7s). Note: the run shows `unresolved-baseline` because hono's base suite has one environment-failing suite in the sandbox (145/146 test files pass — `runtime-tests/node` cannot resolve the workspace package `hono`).
- **Repro** (copyable from any finding): `git checkout <headSha> && npx vitest run <attackFile>` — fails on the PR head, passes on base.

## 2. Real PR with a confirmed differential failure — reverted upstream PR `honojs/hono#4707`

- **PR**: https://github.com/honojs/hono/pull/4707 — **reverted upstream** by commit `212c64f` ("fix(context): revert PR #4707 (#4757)").
- **Live run**: https://faultline-ufb.fly.dev/r/run_ec66c0a91434 — finding `json-fastpath-undefined` (high, ×6 duplicates): the new JSON fast path calls `Response.json(undefined)`, throwing `TypeError: Value is not JSON serializable`, where base returned an empty-body Response.
- **Honest note**: generated on an earlier build with partial coverage (6 attacks, 2 personas dropped out before the router-fallback fix).

## 3. Real PR with an intended behavior change — `honojs/hono#4293`

- **PR**: https://github.com/honojs/hono/pull/4293 ("fix(cookie): support lowercase priority…") — widens the accepted priority inputs intentionally.
- **Zero-finding run (24 attacks)**: https://faultline-ufb.fly.dev/r/run_fd0048d51686 — **24/24 survived, 0 findings**, wall 103s.
- **Earlier zero-finding run (18 attacks)**: https://faultline-ufb.fly.dev/r/run_f2b822eb37be — 18 survived, 0 findings, wall 168s.
- **Getter-edge run (24 attacks)**: https://faultline-ufb.fly.dev/r/run_98bd8fc11524 — 4 findings, all about the new code reading the `priority` accessor property three times instead of twice (valid TS inputs; arguably noise; the challenge flow withdrew one such finding in a live test). This is the same stochastic-coverage caveat as above: every reported finding is a real executed differential failure, but whether a run surfaces exotic accessor edges depends on the personas' hypotheses.
- **Baseline comparison**: the single-model review baseline reports 0 findings on this pair (`eval/results/baseline-clean.json`).

## 4. Fresh open PR — `jshttp/cookie#300` (intent-only change; honest limitation)

- **PR**: https://github.com/jshttp/cookie/pull/300 ("fix: ignore empty Domain and Path attributes in parseSetCookie") — open at run time, not authored by us.
- **Live runs**: earlier build with the intent rule gave 0 findings (https://faultline-ufb.fly.dev/r/run_94bd53e97ed2, 12 attacks, 12 survived); later runs (24 attacks) reported 2–8 findings, all close variants of the PR's stated intent (e.g. whitespace-only `Domain=   `, bare `Domain` attribute): https://faultline-ufb.fly.dev/r/run_27f025aa7bf6.
- **Why this matters**: this is the clearest live example of the disclosed `intent-check is heuristic` limitation — when a PR's intent is "ignore empty X", whitespace-only/bare variants of X can still be reported as differential failures. Findings are still real executed failures; they are just intended changes. Disclosed in README Limitations.

## 5. Honest failure states (not every repo is in scope)

- `sindresorhus/slugify#78` (old ava-era PR): run `run_3cd2c92abe94` → **failed with typed reason** "unsupported: this repo has no recognizable test runner (vitest / jest / node:test)".
- `jshttp/cookie#299`: run `run_b572f7d76196` → same typed unsupported error.

## Gold-set eval (re-runnable)

See the README's gold-set table and `eval/results/` for 16 real historical bug-fix commits (raw per-item results in `eval/results/goldset-results.json`; baseline, single-shot test-writer, speed ablation, and clean-PR exploratory study are alongside).
