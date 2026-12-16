# DEMO.md — run book for live runs (T22)

Operational run book for demonstrating Faultline live or recording the demo (video production is the founder's Gate 3 decision — see `../common/discovery/ultra-fast-buildathon/build/submission/SUBMISSION.md`).

## The one thing

"Watch it break a real pull request live and hand you the failing test that proves it."

## The 3-minute flow (on https://faultline-ufb.fly.dev)

1. **0:00–0:15 — identity.** Paste `github.com/honojs/hono/pull/5199` (a real PR that upstream later reverted) into the landing input and press RUN.
2. **0:15–0:45 — generation.** The attack wall fills as three personas generate ~18 tests via Nexus Auto; the HUD shows the served model and measured tok/s (~700–1,300 tok/s). The pipeline rail advances FETCH → GENERATE → SANDBOX.
3. **0:45–2:15 — execution.** Sandbox prep (~60–90s: clone + install + baseline suite), then attack tiles flip one by one. Broken tiles are red with per-attack ms. Findings appear in the dock as they are confirmed, clustered by root cause (×N duplicate count).
4. **2:15–2:45 — the proof.** Open a finding: crash output, failing test code (downloadable), repro command. Say it: *"this test fails on the PR and passes on base — copy the command and run it yourself."* Optionally press CHALLENGE and type "this is intended behavior" to show defend/withdraw (a re-attack boots fresh sandboxes, ~2 min — say so honestly).
5. **2:45–3:00 — the clean case + eval.** Open `/r/run_f2b822eb37be` (hono#4293: 18 attacks · 0 survivors) and the gold-set table in the README (15/16 reproduced, 3/3 blind).

## Prepared runs (already on the deployed app, shareable)

- **Finding run**: https://faultline-ufb.fly.dev/r/run_f17ecafe2324 (hono#5199 — 5 clustered findings, 18 attacks, 292.7s)
- **Finding run (older build)**: https://faultline-ufb.fly.dev/r/run_ec66c0a91434 (hono#4707 — `json-fastpath-undefined` ×6)
- **Clean run**: https://faultline-ufb.fly.dev/r/run_f2b822eb37be (hono#4293 — 18 attacks, 18 survived, 0 findings, 168.0s)
- **Fresh open PR (intent rule)**: https://faultline-ufb.fly.dev/r/run_94bd53e97ed2 (cookie#300 — 12 attacks, 12 survived, 0 findings, 139.2s)

## Rehearsal log (T22)

Three consecutive live runs on the deployed app (2026-12-16 UTC):

| Run | PR | Result | Wall |
|---|---|---|---|
| run_f2b822eb37be | honojs/hono#4293 | done — 18 attacks, 0 findings | 168.0s |
| run_f17ecafe2324 | honojs/hono#5199 | done — 18 attacks, 5 findings | 292.7s |
| run_94bd53e97ed2 | jshttp/cookie#300 | done — 12 attacks, 0 findings (partial generation disclosed) | 139.2s |

3/3 successful within budget (≤ 5 min run deadline). Known variability: generation occasionally drops a persona when `auto` routes a turn to a model that returns empty content for the JSON prompt (router fallback retries once; partial runs are labeled in the HUD and logs). If a live demo hits it: the run still completes with the remaining personas — do not re-run unless the attack count is below 6.

## Failure controls

- **Live run slow or stuck**: keep the tab open (SSE reconnects); the run has a 5-min hard deadline and reports failure honestly with sandbox cleanup.
- **Unsupported repo**: the app shows the typed reason (e.g. "no recognizable test runner") — pick a PR from a repo with vitest/jest/node:test.
- **Network**: the app is public and stateless per-request; prepared share pages above always render.
- **Never replace the live claim with a fixture**: every run shown is a real execution; no seeded findings exist anywhere in the codebase.
