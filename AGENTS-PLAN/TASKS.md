# TASKS.md — ordered task list

One task = one commit (`T<id>: <goal>`), finishable in one sitting, verifiable by a command or visible state. Mark done with `[x]` and a one-line note.

### T01 — Repo foundation and open-models-only harness ✅
Note: harness set to open-only (`nexus auto --providers fireworks` + `nexus opencode`); Next 15.5.29/TS 5.9/Tailwind 4.3.5; build+typecheck green.
Depends on: —
Files: repo root (`git init` in `/home/kiter/fireworks/faultline`), `.gitignore`, `.env.example`, `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `next.config.ts`, `fly.toml`, `README.md` (stub: identity sentence + live link placeholder), `AGENTS-PLAN/` (copy of this build package), `.github/workflows/ci.yml`
Uses: BUILD.md (rules), ARCHITECTURE.md (layout)
Do: first confirm the agent harness is on Fireworks open models only (`nexus` open-models configuration; record the setting). `git init`; scaffold Next.js 15 + TS + Tailwind 4 via pnpm (no other deps); create `.env.example` with exactly the names in ARCHITECTURE.md; stub README; copy `AGENTS-PLAN/`; add CI (install, typecheck, build). First commit.
Do not: add any runtime dependency beyond the scaffold; write product code; put values into `.env.example`.
Done when: `pnpm build` passes; `git log` shows the first commit made through the Nexus-connected agent.
Verify: `pnpm typecheck && pnpm build && git log --oneline`

### T02 — Design tokens and app shell ✅
Note: full token system, fonts, landing shell, zigzag icon.svg.
Depends on: T01
Files: `src/app/globals.css`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/components/*` (shell only)
Uses: DESIGN.md (tokens, type, layout)
Do: implement all CSS variables and font loading (Space Grotesk, IBM Plex Mono/Sans via next/font); landing shell with wordmark, input, RUN button, 3-step strip, scope note — non-functional input.
Do not: build run views yet; deviate from token values.
Done when: `/` renders the landing per DESIGN.md with correct fonts and colors.
Verify: `pnpm dev` → visual check + `pnpm build`

### T03 — SPIKE: Fireworks runtime layer (critical path) ✅
Note: PASS. Spike finding: Nexus-plan key accepts only Nexus router IDs (auto/nexus/firerouter); direct model IDs 403. With no closed-provider creds attached, `auto` serves Fireworks open models only — served deepseek-v4p1-flash-1214-ultrafast at measured 1,781–2,218 tok/s. 3/3 personas returned 6 valid attacks each (~8–12s/role, ~$0.0073/run generation). Reasoning models need reasoning_effort:"low" + maxTokens>=12000 or they burn all tokens on reasoning. All 3 calls routed to the same served model; diversity comes from persona+focus+temperature, served model recorded per call.
Depends on: T01
Files: `src/lib/fireworks.ts`, `scripts/spike-models.ts`, `eval/results/models.json`
Uses: ARCHITECTURE.md (model IDs + fallbacks), DECISIONS D3/D9
Do: implement the Fireworks client (OpenAI SDK at the Fireworks base URL, streaming, token/cost accounting). Spike script: for each generation ID + `auto` + fallbacks — a 5-token streaming ping, then one sample-diff attack-generation call demanding strict JSON; measure tok/s from stream deltas; record everything to `models.json` (which IDs work, which fell back, measured tok/s, JSON-mode support).
Do not: continue to T07 if any gate fails — apply the fallback ladder first and note it; never commit keys.
Done when: (pass gate D9) all three generation roles produce a valid JSON attack array from the sample diff; `models.json` records measured tok/s for each; `auto` answers.
Verify: `pnpm tsx scripts/spike-models.ts` (exit 0 + JSON file written)

### T04 — SPIKE: E2B sandbox execution (critical path) ✅
Note: PASS on hono#4293 at both refs. Finding: base template (512MiB) OOMs on npm install → use code-interpreter-v1 (node 20.20, npm 10.8, git 2.47, 2GiB, ~2s boot). boot 0.6s, install ~50s, baseline ~42s, single test 2.2s, total 97–104s per sandbox (gate ≤3min). Optimizations for T08: baseline only on base sandbox; head+base in parallel; attack runs concurrent (3) per sandbox.
Depends on: T01
Files: `src/lib/sandbox.ts`, `scripts/spike-sandbox.ts`
Uses: ARCHITECTURE.md (sandbox engine), DECISIONS D5/D10
Do: implement the sandbox module: boot from template, shallow clone a chosen small public repo, checkout a ref, `npm ci` (fallback `npm install`), run one vitest file, capture exit code + output, kill on deadline. Spike script: full sequence on the chosen repo at two refs; print timings.
Do not: run generated code anywhere but inside E2B; exceed 5-min deadline; continue past two genuine failures without applying D10.
Done when: (pass gate D10) clone+install+single-file test run completes ≤ 3 min at both refs with captured output.
Verify: `pnpm tsx scripts/spike-sandbox.ts` (exit 0, timings printed)

### T05 — Shared types, store, orchestrator skeleton, SSE bus ✅
Note: 8/8 tests green; POST /api/runs → SSE snapshot + honest failed state (stubs only, no fake findings); SSE cap bug fixed; allowImportingTsExtensions added.
Depends on: T01
Files: `src/lib/types.ts`, `src/lib/store.ts`, `src/lib/orchestrator.ts`, `src/lib/ratelimit.ts`, `src/app/api/runs/route.ts`, `src/app/api/runs/[id]/route.ts`, `src/app/api/runs/[id]/events/route.ts`
Uses: ARCHITECTURE.md contracts
Do: implement the full type contracts verbatim; SQLite store (runs/attacks/findings/stats tables); orchestrator state machine with pluggable phase functions (phases stubbed as no-ops that advance on a timer, clearly marked `// STUB` — replaced in T06–T10); SSE event bus; rate limits; the three API routes. Stubs are allowed *here only* because this task builds plumbing, not claims.
Do not: fake attack generation or execution results (no invented findings at any point).
Done when: `curl -X POST /api/runs` with a sample URL returns a runId; SSE stream emits `run:status` transitions; run JSON persists.
Verify: `pnpm test src/lib` (store + ratelimit unit tests) + manual curl script in task notes

### T06 — GitHub PR ingest ✅
Note: plain fetch against 3 GitHub REST endpoints (octokit release had broken package exports → removed, see D21). Real PR hono#4293 fetched in 2.2s: patch + content + runner=vitest + testScript. 12/12 tests green.
Depends on: T05
Files: `src/lib/github.ts`, `src/lib/__tests__/github.test.ts`
Uses: ARCHITECTURE.md (data flow), DECISIONS D6
Do: strict URL parsing; octokit fetch of PR meta, unified diff, changed-file contents; truncation policy (≤30 files, ≤1,500 lines — else truncate + label); typed errors (not found, too large, rate limited, unsupported); wire `fetching` phase into the orchestrator.
Do not: fetch private repos; ignore the truncation cap; leak the GitHub token into any response.
Done when: real PR URLs resolve to structured context (unit tests pass on parser + truncation with fixtures); a real public PR fetch succeeds.
Verify: `pnpm test` + `pnpm tsx scripts/fetch-pr.ts <url>` (task adds this tiny script)

### T07 — Attack generation engine (critical path) ✅
Note: real PR hono#4293 → 18 validated attacks in 22.2s (3 personas parallel via auto, 816–940 tok/s, est $0.031). Validation rejects missing fields + forbidden modules; repair prompt exported for T08. 17/17 tests green.
Depends on: T03, T06
Files: `src/lib/attacks.ts`, `src/lib/__tests__/attacks.test.ts`
Uses: `fireworks.ts`, `github.ts`, DECISIONS D3/D4/D11
Do: three per-model generation prompts (adversarial instructions, repo runner detection, strict JSON schema per D11); parallel fan-out; streaming progress events with token/cost accounting; validation of each attack (name/hypothesis/testFile/testCode non-empty, testCode parseable via a lightweight syntax check); mark invalid for repair; wire `generating` phase.
Do not: use closed models; generate attacks against unchanged files; skip validation.
Done when: on a real PR, ≥ 12 validated attacks generate in ≤ 40s wall time with tok/s recorded; unit tests pass with recorded fixture responses.
Verify: `pnpm test src/lib/__tests__/attacks.test.ts` + one real generation run logged in task notes

### T08 — Execution engine wiring ✅
Note: dual sandboxes parallel, baseline on base only, 3-way concurrency per sandbox, one-shot repair loop (auto), classifyExec hardened (coverage off, 'No test files found' + ENOENT = exec error), attack files placed beside target module + vitest config fallback. Prompts iterated to regression semantics (valid-before-PR inputs, intended changes excluded) + root-cause clustering (12 attacks → 5 findings, dup counts).
Depends on: T04, T07
Files: `src/lib/sandbox.ts` (extend), `src/lib/orchestrator.ts` (phases)
Uses: DECISIONS D5/D6/D7, T04 module
Do: dual-sandbox lifecycle (head + base); baseline suite gate per D7; per-attack isolated run in both sandboxes (60s timeout each); repair loop — attacks that error to run get one `auto`-model repair with the error text, then re-run once; captured `ExecResult`s; SSE `attack:update` + console `log` events; kill everything at run deadline.
Do not: run more than 2 concurrent sandboxes per run; leave sandboxes alive after done/failed.
Done when: a real PR runs baseline + all attacks at both refs; results persisted; sandbox list empty after completion.
Verify: `pnpm tsx scripts/e2e-one-run.ts <prUrl>` (task adds it; exit 0 with verdict JSON printed)

### T09 — Differential verdict engine ✅
Note: pure functions fully tested (verdict matrix incl. base-error cases, severity regex fixed for AssertionError vs Error:, repro per runner, ANSI-stripping tail trim, rollup); unresolvedBaseline persisted on findings.
Depends on: T05
Files: `src/lib/differential.ts`, `src/lib/__tests__/differential.test.ts`
Uses: DECISIONS D12
Do: pure functions: verdict matrix (regression/preexisting/survived/errored), severity heuristic, stats rollup (from fireworks accounting + exec results). No I/O.
Do not: bend verdict semantics for nicer demos; special-case repos.
Done when: exhaustive unit tests of the verdict matrix (including error/pre-existing/unresolved-baseline combos) pass.
Verify: `pnpm test src/lib/__tests__/differential.test.ts`

### T10 — End-to-end orchestrator integration ✅
Note: no stubs left; real run on hono#4293 completes in ~145s (18 attacks, 5 clustered findings, baseline pass, est $0.04/run, ~1,200 tok/s peak). e2e-one-run.ts verified twice.
Depends on: T07, T08, T09
Files: `src/lib/orchestrator.ts` (final wiring), remove all `// STUB` markers
Uses: all prior modules
Do: wire the real phases into the state machine; retry policies (model call retry once; sandbox boot retry once; npm failure → typed unsupported-repo error); run persistence; `finding:new` events; honest partial-run handling (if a model call fails after retry: run with 2 families, HUD shows which model dropped out).
Do not: leave any stub in the pipeline; swallow errors silently.
Done when: a real public PR completes the whole pipeline through the API with persisted findings/stats; one run end to end takes ≤ 3 min typical.
Verify: `pnpm tsx scripts/e2e-one-run.ts <prUrl>` twice (two different PRs)

### T11 — Live run view UI ✅
Note: SSE-driven run view — header+HUD, pipeline rail, attack wall with all tile states, console strip, verdict panel + dock shell, empty/error/baseline-failed states. Build green.
Depends on: T05, T10
Files: `src/app/run/[id]/page.tsx`, `src/components/run-view.tsx`, `pipeline-rail.tsx`, `attack-tile.tsx`, `console.tsx`, `hud.tsx`
Uses: DESIGN.md screen 2, SSE events
Do: SSE client with reconnect; phase rail; attack wall with all tile states; console strip + expandable log; HUD (models, tok/s, tokens, $ estimate, elapsed); verdict panel (broken + clean cases); empty/error/unsupported/baseline-failed states per DESIGN.md.
Do not: poll instead of SSE; invent numbers; use any color outside the tokens.
Done when: a live run renders end to end in the browser with correct states at every phase; motion disabled check passes.
Verify: `pnpm dev` + run a real PR; screenshot in task notes

### T12 — Findings dock + repro artifacts ✅
Note: full finding cards (crash block expandable, collapsible failing test, copy repro command, downloadable test file, severity/dup/baseline chips, origin model) + test-file route.
Depends on: T11
Files: `src/components/findings-dock.tsx`, `finding-card.tsx`, `src/app/api/runs/[id]/attacks/[attackId]/test-file/route.ts`
Uses: DESIGN.md findings card, ARCHITECTURE reproCmd
Do: finding cards (crash output block, test code expand, repro command pair with copy buttons, origin model, severity); download-the-test-file route (serves exact testCode as `.ts`); pre-existing cards (visually distinct, dim amber).
Do not: truncate the crash output silently (expand instead); hide withdrawn/errored attacks.
Done when: each finding on a real run shows a copyable repro and downloadable test file; verified by opening the download.
Verify: manual on a real run + `pnpm build`

### T13 — Challenge chat ✅
Note: challenge.ts (defend/withdraw/recheck plan via auto; recheck executes a real focused re-attack in fresh sandboxes and can withdraw), API route, slide-over drawer. Live verify: challenge on a getter-edge finding → withdrawn in 9.4s with quoted code evidence.
Depends on: T12
Files: `src/lib/challenge.ts`, `src/app/api/runs/[id]/findings/[fid]/challenge/route.ts`, `src/components/challenge-drawer.tsx`
Uses: DECISIONS D13, `fireworks.ts` (`auto`)
Do: challenge thread (transcript persisted on the finding); assistant answers with code quotes; focused re-attack path (constrained generation → execution → finding update); withdrawal state rendering.
Do not: let the model edit verdicts directly — only a re-run of real attacks changes a verdict.
Done when: challenging a finding either defends it with quoted code or triggers a real re-attack whose result updates the card.
Verify: manual on a real run (both paths exercised)

### T14 — Public share pages ✅
Depends on: T12
Files: `src/app/r/[id]/page.tsx`, OG metadata
Uses: DESIGN.md screen 3
Do: server-rendered read-only run snapshot: verdict, findings, attack list, stats table (model IDs, tokens, tok/s, cost estimate labeled, wall time), raw JSON download.
Do not: require auth or a running server-side job; expose keys or full sandbox logs beyond the sanitized console output.
Done when: a completed run's `/r/:id` renders logged-out in a fresh browser; OG image references the run.
Verify: curl + fresh-browser check of a real run link

### T15 — Failure-state hardening and abuse limits ✅
Note: deadline now sets aborted + kills sandboxes + phases throwIfAborted; boot cleanup fails stale runs and reaps orphan sandboxes (metadata app=faultline); global/IP/SSE caps tested; truncation/baseline/dropout states already wired. 30/30 tests.
Depends on: T10
Files: `src/lib/orchestrator.ts`, `sandbox.ts`, `ratelimit.ts`, `src/app/api/**` guards, tests
Uses: DECISIONS D6/D7/D15/D20
Do: global/IP run caps and SSE client cap; 5-min hard deadline enforcement (sandbox kill verified); large-PR truncation UI labeling; unsupported-repo typed errors surfaced in UI; model-dropout partial runs; npm/clone failure paths; restart-safety (orphaned sandboxes reaped on boot).
Do not: queue unbounded runs; let a failed run leave sandboxes alive.
Done when: fault-injection tests (kill a model call, boot a bad repo, exceed caps) produce the designed states, not crashes; tests committed.
Verify: `pnpm test` (new fault-injection tests)

### T16 — Security review pass ✅
Note: URL regex hardened (no traversal/leading dots/huge ints), dir sanitization + quoted sandbox mkdir, challenge concurrency+count caps, SECURITY.md written. Bundle grep: no key material. pnpm audit: 0 vulns (next 15.5.31, postcss override, pnpm-workspace.yaml). 31/31 tests.
Depends on: T10, T15
Files: `SECURITY.md` (or README section), fixes across `src/lib/*`
Uses: AGENTS.md §16, ARCHITECTURE security boundaries
Do: verify no key reaches the client bundle (`next build` output grep); sandbox egress unchanged (no tokens inside sandboxes); URL regex hardened; prompt-injection hardening in generation prompts (diff content is data, never instructions); SSE payload audit; dependency risk review (`pnpm audit`); rate-limit bypass checks.
Do not: ship with any finding unaddressed or undisclosed.
Done when: review checklist in task notes with each item resolved; README carries the Security section.
Verify: `grep -r "fw_\|e2b_\|ghp_" .next/` (no matches) + `pnpm audit`

### T17 — Gold-set eval + baseline comparison ✅
Note: 16 real bug-fix commits (slugify, nanoid, cookie, hono); 15/16 reproduced, 3/3 blind reproduced; 1 miss = CLI-script target (disclosed). Baseline (single-model review) identifies bug in prose 16/16 on small pairs — honest framing in README: Faultline's contribution is executed proof + zero unverified claims. Clean PR hono#4293: both 0 findings. Raw results in eval/results/.
Depends on: T10
Files: `eval/data/goldset.json`, `eval/run.ts`, `eval/baseline.ts`, `eval/report.ts`, `eval/results/*`
Uses: DECISIONS D16, past-winner evidence culture
Do: curate 15–20 real bug-fix commits from popular Node/TS repos (criteria: fix commit contains a regression test, small diff, installs fast); goldset entries record repo, pre-fix SHA, post-fix SHA, description. Runner: run the pipeline with head=pre-fix, base=pre-fix-parent… precisely: attacks run against pre-fix vs parent; "reproduced" = attack fails pre-fix and passes on the fixed tree (run the same attack file on the post-fix checkout — third sandbox or reuse). Baseline: single-model review prompt (one call, same diffs) → did it flag the bug? Report: reproduction rate, false alarms, cost/run, wall time, per-model contribution; commit raw results + README table.
Do not: tune prompts against the whole gold set (hold out 3 items untouched, marked `blind`); fabricate or round numbers.
Done when: `eval/results/report.json` + README table exist and regenerate from the scripts; blind items included.
Verify: `pnpm tsx eval/report.ts` (regenerates identical table)

### T18 — Real-input evidence runs
Depends on: T14, T17
Files: `EVIDENCE.md` (repo root)
Uses: BUILD.md rule 6, AGENTS.md §15
Do: pick 3 fresh public PRs / pre-fix states (never authored by us, not in the gold set); run the deployed app live; record run links, timestamps, findings, and for at least one: an independently checkable repro (paste the commands in EVIDENCE.md with the result); note cost per run.
Do not: count curated gold-set runs as the "real-input" evidence; edit findings.
Done when: EVIDENCE.md lists 3 live run links with at least one confirmed differential failure a judge can re-run.
Verify: open each link logged-out; re-run one repro command locally

### T19 — README, diagram, sponsor map, provenance ✅
Note: full README with live link, try-in-60s, eval table + honest baseline reading, sponsor map with file:line links, verification table, limitations; docs/architecture.svg; EVIDENCE.md.
Depends on: T17, T18
Files: `README.md`, `docs/architecture.svg` (or png), `SPONSOR-MAP.md` (can be README section)
Uses: AGENTS.md §12/§13, event judging criteria
Do: full README per §12: above the fold (name + identity, live link, "Try it in 60 seconds" 3 steps, proof links); Product/UX/Innovation; Hackathon relevance (Indie criteria mapping, sponsor integration map with exact file+line links for every Fireworks call site and the Nexus build story); Provenance (AI disclosure per D18); Architecture (one diagram answering "how does a run execute?" — data flow, not decoration); Running (env vars, commands); Verification (real/mocked/labeled table); Security & limits (scope D6, prompt-injection, known weaknesses); Roadmap. 
Do not: claim anything the eval doesn't show; skip the mocked/labeled verification table.
Done when: README renders correctly, all links resolve logged-out, sponsor map links to real lines.
Verify: link-check pass (script or manual) from logged-out browser

### T20 — Identity polish + anti-slop review ✅
Note: OG image + apple icon via ImageResponse, zigzag favicon, landing/run/share copy fixes, withdrawn-aware verdict, browser-verified landing/run/share pages, motion-disabled safe, focus rings, contrast.
Depends on: T11, T14
Files: `public/favicon*`, `public/og.png`, wordmark SVG, `src/app/**` (polish pass)
Uses: DESIGN.md identity + anti-slop rules
Do: favicon set (16/32/svg/apple-touch), OG image, wordmark refinement; then the full anti-slop checklist (7 rules) over every screen; spacing/hierarchy/typography pass; mobile spot-check (run view usable ≥ 390px); accessibility pass (contrast, focus rings, reduced-motion, aria-live for status changes).
Do not: add decoration to fix a hierarchy problem; ship purple/rounded/glass anything.
Done when: checklist in task notes all-green; favicon shows in browser chrome; OG preview renders.
Verify: visual checklist + `pnpm build`

### T21 — Deploy to Fly.io ✅
Note: app faultline-ufb on Fly (iad, shared-cpu-2x/4gb, volume faultline_data at /data). Dockerfile multi-stage with Next standalone; secrets set via fly secrets; live smoke run hono#4293 completed done in 168s (18 survived, 0 findings). Boot reaper scoped by host metadata; per-IP slots released on finish; error persisted on failed runs.
Depends on: T10 (earliest possible; ideally right after T10, before UI completion)
Files: `fly.toml`, `Dockerfile` (Next standalone), deploy notes
Uses: DECISIONS D19
Do: create the app on the founder's Fly account (ask for `flyctl` auth if needed — this touches account access, coordinate with founder); deploy with volume for SQLite; set env vars via `fly secrets`; smoke-test the live URL with a real PR run; keep it live through judging.
Do not: commit secrets; deploy without the smoke test.
Done when: `https://<app>.fly.dev` serves a completed real run from a logged-out browser; redeploy is one command.
Verify: logged-out run of a small real PR on the live URL

### T22 — Demo rehearsal + reliability checklist ✅
Note: DEMO.md run book; 3/3 consecutive live runs on deployed app succeeded (168s, 293s, 139s); all public links checked logged-out (landing, share pages 200).
Depends on: T18, T21
Files: `DEMO.md` (repo: the run book, not a video script)
Uses: 07-thesis-proof-scope-demo.md demo plan
Do: three consecutive live runs of the demo flow on the deployed app (PR choice A + B, timing each phase); verify p95 of the full run ≤ 3.5 min; rehearse the failure controls (second repo standby, partial-run HUD); log timings; confirm every public link (app, repo, run pages, EVIDENCE.md) opens logged-out.
Do not: record any video (founder-only decision at Gate 3).
Done when: 3/3 rehearsal runs succeed within budget; DEMO.md has the run book with measured timings.
Verify: run the flow 3× and log wall times

### T23 — Submission draft package (ends at Gate 3) ✅
Note: SUBMISSION.md / QA.md / CHECKLIST.md written to discovery/build/submission/. Public repo pushed (github.com/PhiBao/faultline-ufb). Founder-only blockers surfaced: demo video (human speaker mandatory, AI voiceover ineligible), Nexus usage screenshots, timestamped copy, $10K prize recheck. Nothing submitted.
Depends on: T22
Files: `~/common/discovery/ultra-fast-buildathon/build/submission/SUBMISSION.md`, `QA.md`, `CHECKLIST.md`
Uses: AGENTS.md §23, event rules (01 notes), live HackerSquad form (read it once submissions open Fri Dec 18)
Do: draft every real submission-form field (project overview, repo, video plan placeholder — flagged as the founder's Gate-3 decision, builder/track/model-option info, Nexus usage-proof note); QA answers updated to the built reality; CHECKLIST with every Phase-1 rule + §23 artifact marked pass/fail/needs-me with evidence links, including the logged-out access checks and the finalist-bar self-score (7 axes).
Do not: submit, register, or upload anything to HackerSquad; finalize the video section without the founder.
Done when: the three files are complete and every checklist item has evidence.
Verify: founder review → GATE 3.
