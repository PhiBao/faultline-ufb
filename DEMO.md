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

- **Finding run (24 attacks)**: https://faultline-ufb.fly.dev/r/run_8b7da46073ef (hono#5199 — 3 clustered findings, 121s)
- **Finding run (5 clusters)**: https://faultline-ufb.fly.dev/r/run_f17ecafe2324 (hono#5199 — 18 attacks, 5 clustered findings, 292.7s)
- **Finding run (older build)**: https://faultline-ufb.fly.dev/r/run_ec66c0a91434 (hono#4707 — `json-fastpath-undefined` ×6)
- **Zero-finding run (24 attacks)**: https://faultline-ufb.fly.dev/r/run_fd0048d51686 (hono#4293 — 24/24 survived, 0 findings, 103s)
- **Getter-edge run (24 attacks)**: https://faultline-ufb.fly.dev/r/run_98bd8fc11524 (hono#4293 — 4 accessor read-count findings, valid TS but arguably noise)
- **Zero-finding run (18 attacks)**: https://faultline-ufb.fly.dev/r/run_f2b822eb37be (hono#4293 — 18/18 survived, 0 findings, 168.0s)
- **Intent-only PR (heuristic limit)**: https://faultline-ufb.fly.dev/r/run_27f025aa7bf6 (cookie#300 — 3 findings, all close variants of the intended change)

## Rehearsal log (T22)

Three consecutive live runs on the deployed app (2026-12-16 UTC):

| Run | PR | Result | Wall |
|---|---|---|---|
| run_8b7da46073ef | honojs/hono#5199 | done — 24 attacks, 3 findings | 121s |
| run_fd0048d51686 | honojs/hono#4293 | done — 24 attacks, 0 findings | 103s |
| run_94bd53e97ed2 | jshttp/cookie#300 | done — 12 attacks, 0 findings | 139s |

All runs on the deployed app completed within the 5-min deadline. Known variability: generation is stochastic and Nexus Auto is a per-turn lottery (ultra-fast ~700–2,100 tok/s, standard ~300, glm ~80–140). The app re-rolls slow routes twice, retries JSON failures with reasoning off, and bounds each persona at 120s; partial runs are labeled in the HUD. The same PR can yield 0–5 findings across runs — if a live demo run returns 0 findings on hono#5199, open the prepared finding run above instead (do not fake a run).

## Ops notes

- The Fly app scales to zero when idle: the first visit after idle takes ~5–6s to wake (measured cold start), warm requests ~0.7s. Tell the judge "first load may take a few seconds" or open the app once before the demo.
- While a run is active, a self keep-alive (every 20s) holds the machine awake; runs are bounded by the 5-min deadline.

## Failure controls

- **Live run slow or stuck**: keep the tab open (SSE reconnects); the run has a 5-min hard deadline and reports failure honestly with sandbox cleanup.
- **Unsupported repo**: the app shows the typed reason (e.g. "no recognizable test runner") — pick a PR from a repo with vitest/jest/node:test.
- **Network**: the app is public and stateless per-request; prepared share pages above always render.
- **Never replace the live claim with a fixture**: every run shown is a real execution; no seeded findings exist anywhere in the codebase.
