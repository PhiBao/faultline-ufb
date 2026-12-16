# FAULTLINE

**The second machine tries to break what the first one wrote — and only shows you crashes it can prove, as failing tests you can run yourself.**

Faultline is the adversarial verifier for AI-written code. Paste any public GitHub pull request; it generates ~18 adversarial tests across three personas (routed through Fireworks Nexus Auto), executes them against the PR and its base branch in isolated E2B sandboxes, and reports only **differential failures** — a test that fails on the PR and passes on main, shipped with the crash output and a copyable repro command. When nothing breaks you get a clean verdict you can act on: *18 attacks · 0 survivors*.

- **Live app**: `https://faultline-ufb.fly.dev` (paste a public Node/TS PR URL — e.g. `github.com/honojs/hono/pull/4293`)
- **Proof**: [architecture diagram](docs/architecture.svg) · [gold-set eval results](#gold-set-eval) · [evidence runs](EVIDENCE.md) · [security review](SECURITY.md)
- **Built for**: Fireworks Ultra-fast Buildathon — **Indie track**, **open-weight-only** model option.

## Try it in 60 seconds

1. Open the live app. The landing page shows **finished runs** (public records from real PRs) and one-click example PR chips; or paste any public PR URL from a Node/TS repo with a runnable test script (vitest, jest, or node:test). Example: `github.com/honojs/hono/pull/4293`.
2. Watch the run: the attack wall fills as the four personas generate ~24 tests (in parallel with sandbox prep), then each attack flips **survived** (green) or **broken** (red) as it executes in both sandboxes. The HUD shows every served model, measured tok/s, tokens, and estimated cost live.
3. Open any broken finding: it carries the failing test code (downloadable), the raw crash output, the exact repro command (`git checkout <head> && npx vitest run <file>`), and a **challenge** box. Disagree with a finding? Challenge it — the author defends with code evidence, concedes, or writes a focused re-attack and executes it for real (a finding can be withdrawn; withdrawals stay visible).

> Scope (honest): public Node/TS repos with a runnable test script. Large PRs are truncated with a visible label (≤30 files / ≤1,500 diff lines); >500-file PRs are rejected. See [Limitations](#limitations-and-roadmap).

---

## Product

**Who it is for**: a senior engineer or maintainer on a small team where AI agents write most of the code — the person who today either re-derives every finding from a noisy review bot or rubber-stamps diffs.

**The problem**: in 2026 the bottleneck moved from writing code to trusting it. AI review tools produce opinions, and a measurable share are fabricated (Doist's public engineering write-up measured ~10–18% fabricated findings in its internal bot before they switched to voting councils — and even voted findings still require a human to re-verify). The workaround is the human re-doing the verification.

**The value proposition**: every Faultline finding is an **executed fact** — a test that failed on the PR and passed on base, with the crash output and a runnable repro. Verification stops being "re-derive every opinion" and becomes "read what actually crashed". Clean PRs get a verdict you can act on.

**Why now**: adversarial verification needs volume — ~18 targeted attack tests per PR, each generated and executed. At 50 tok/s and frontier pricing that is minutes and dollars per PR; on Fireworks open models through Nexus Auto (measured 700–1,300 tok/s in these runs) plus sub-second-boot E2B sandboxes, a full run fits in about two minutes for ~$0.03–0.05.

**Key insight**: uncorrelated false positives are an opinion problem; a differential failing test is a fact. Redundancy-as-quality only became affordable at ultra-fast open-model token rates.

**Why us**: we are the user — this project itself was written by a coding agent on Nexus Auto, and the trust gap is our daily workflow.

## User Experience

**Primary workflow**: paste PR URL → pipeline rail (fetch → generate → sandbox → baseline → attack → verdict) → attack wall tiles flip → findings dock (crash output, failing test, repro command, origin model, duplicate count) → challenge chat → public share page.

**Activation moment**: the first differential failure card flipping red with real crash output — or the clean verdict: *"18 attacks · 0 survivors — no differential failures"*.

**Important interactions**:
- **Attack wall**: one tile per attack, live state (queued → running → survived / broken / preexisting / errored) with per-attack execution ms.
- **Findings**: clustered by root-cause signature — 18 attacks hitting the same bug collapse into one finding with a `×N` duplicate count.
- **Challenge**: slide-over drawer; a real re-attack executes in fresh sandboxes to settle disputes; withdrawals remain visible and are excluded from the count.
- **Public share page** `/r/:id`: server-rendered record (verdict, findings, all attacks, measured stats, raw JSON download, OG metadata).
- **HUD**: served model, measured tok/s from stream deltas, tokens, cost estimate (labeled estimate), wall time.

**Differentiation**: CodeRabbit / Bugbot / Greptile / Doistbot's council all emit opinions (voting reduces noise but does not verify). Faultline only reports what executed. It is not a test-suggestion tool: it adversarially tries to break the change and proves the break.

## Innovation

What becomes possible that was not before:
- **Execution-grounded review findings** at interactive speed (minutes → seconds), on open-weight models.
- **Differential verdicts** as the only signal: `fail(head) + pass(base) = regression`; everything else is honestly classified (preexisting, survived, errored).
- **Regression semantics in the generator**: personas are instructed to assert behavior that was valid **before** the PR and exclude intended changes shown in the diff/tests; inputs must respect the declared types.
- **Root-cause clustering** of independent attacks by normalized crash signature.
- **Trust through withdrawal**: challenges can change a verdict only via a real re-execution, and withdrawn findings stay visible.
- **Speed as volume**: four adversarial personas × 6 attacks (24) run in parallel through Nexus Auto — median 30.1s at 857 tok/s vs 61.2s at 250 tok/s on the standard tier across 3 trials (ablation in `eval/results/speed.json`). The ultra-fast tier buys more adversarial coverage per minute, not just lower latency.

What technology enables it: Fireworks Nexus Auto routing each generation turn to open-weight models (observed in the final gold-set runs: `deepseek-v4p1-flash-1214-ultrafast` up to 2,104 tok/s; median peak 1,394 tok/s); E2B sandboxes for isolated dual execution; strict JSON attack contracts with an `intentCheck` field and a one-shot repair loop.

## Hackathon Relevance

- **Track**: Indie. **Model option**: open-weight only — no closed-provider credentials are attached to any request; the Nexus-plan key accepts only the Nexus router IDs (`auto`/`firerouter`), and with a Fireworks key only, `auto` serves Fireworks-hosted open models (recorded per call via `response.model`). The whole build was made through Nexus Auto in OpenCode, restricted to Fireworks open models (`nexus auto --providers fireworks`).
- **How the product addresses each Indie criterion**:
  - *User value (40%)*: the verification bottleneck for AI-written code; time saved is the human re-verification of every finding (now zero — findings are repros).
  - *Technical execution (30%)*: parallel multi-persona generation, dual-sandbox differential execution, repair loop, clustering, SSE live UI, restart safety, 31 unit tests, honest failure states.
  - *Presentation and demo (25%)*: a live crash with a repro command on a PR the team did not author; clean-verdict case; measured HUD.
  - *Documentation (5%)*: this README, `SECURITY.md`, `EVIDENCE.md`, `AGENTS-PLAN/`, re-runnable eval harness.

### Sponsor integration map (Fireworks)

| What Fireworks does in Faultline | Exact files / lines |
|---|---|
| Runtime client: OpenAI-compatible SDK at `https://api.fireworks.ai/inference/v1`; server-side key only | `src/lib/fireworks.ts:8`, `src/lib/fireworks.ts:118-140` |
| Model registry: four adversarial personas + Nexus Auto (`auto`) for repair, challenge, baseline; open-weight-only by construction (no closed creds) | `src/lib/fireworks.ts:37-90` |
| Per-served-model pricing table (cost estimates track the model that actually served the turn) | `src/lib/fireworks.ts:95-116` |
| Streaming with measured tok/s (stream deltas + usage), TTFT, cost accounting | `src/lib/fireworks.ts:185-252` |
| Strict-JSON calls with parse-validate-retry + router fallback chain (`auto` → `firerouter`) | `src/lib/fireworks.ts:278-358` |
| Attack generation fan-out — 4 personas in parallel, one `auto` turn each, overlapped with sandbox prep | `src/lib/attacks.ts:71-145`, `src/lib/orchestrator.ts:254-354` |
| Repair loop — one `auto` call per non-running attack with the execution error | `src/lib/attacks.ts:228-270`, `src/lib/orchestrator.ts:434-486` |
| Challenge chat + re-attack planning — `auto` defends/concedes/writes a focused re-attack | `src/lib/challenge.ts:91-215` |
| Baseline comparison + single-shot test-writer + clean-PR alarm study + speed ablation — all via `auto` | `eval/baseline.ts`, `eval/testwriter.ts`, `eval/cleanpr.ts`, `eval/speed.ts` |
| Per-run model/token/cost stats → HUD + share page + eval results | `src/lib/orchestrator.ts:228-250`, `src/lib/types.ts:23-55` |

E2B is execution plumbing (disclosed): `src/lib/sandbox.ts` (dual sandboxes, Node 22 runtime, baseline gate, isolated attack runs, repair classification, orphan reaping).

### Gold-set eval

The harness (`eval/`) evaluates real historical bug-fix commits from public repos (slugify, nanoid, cookie, hono). Each commit is presented as a **differential pair**: head = buggy state (the fix's parent), base = fixed state (the fix commit), with the maintainers' fix diff and test files hidden; the title is neutralized. **Reproduced** = at least one generated attack fails on the buggy state and passes on the fixed state. Items marked *blind* were never inspected while tuning prompts. The baseline is a single-model review (opinions only, no execution) on the same pair.

| Item | Blind | Known bug | Faultline reproduced | Clusters / attacks | Baseline (opinions) flagged | Wall | Est. cost |
|---|---|---|---|---|---|---|---|
| slugify-emoji |  | discarded emoji leaving invisible combining marks | **yes** | 1 / 24 | yes | 73.7s | $0.065 |
| slugify-options-undefined |  | options set to undefined overriding the defaults | **yes** | 1 / 24 | yes | 65.5s | $0.057 |
| slugify-backslash |  | backslash removed when it is the separator or preserved | **yes** | 1 / 24 | yes | 51.7s | $0.047 |
| slugify-preserve-translit |  | preserveCharacters throwing for some characters when transliterate | **yes** | 1 / 24 | yes | 65.3s | $0.023 |
| slugify-locale | yes | locale option dropping letters for Turkish and Azerbaijani | **yes** | 1 / 24 | yes | 57.4s | $0.020 |
| nanoid-non-integer-size |  | non-integer size in customRandom | **yes** | 2 / 24 | yes | 283.5s | $0.064 |
| nanoid-byte-request |  | size customRandom's byte request from the ID length | **yes** | 3 / 24 | yes | 158.7s | $0.037 |
| nanoid-cli-fractional |  | CLI validation of fractional and infinite ID sizes | no | 0 / 12 | yes | 182.4s | $0.044 |
| nanoid-cli-alphabet | yes | cli alphabet validation | no | 0 / 12 | yes | 159.9s | $0.006 |
| cookie-boolean-attrs |  | skip over of boolean attributes | **yes** | 6 / 24 | yes | 292.2s | $0.070 |
| hono-jwt-b64sig |  | throw JwtTokenInvalid when the signature is not valid base64 | **yes** | 1 / 24 | yes | 161s | $0.043 |
| hono-accept-neg-q |  | clamp a negative q to 0, not 1 | **yes** | 4 / 24 | yes | 153.5s | $0.055 |
| hono-accept-q-case |  | treat the q parameter name as case-insensitive | **yes** | 3 / 24 | yes | 159.4s | $0.045 |
| hono-linear-empty-seg | yes | don't match an empty path segment as a param | **yes** | 1 / 24 | yes | 193.2s | $0.020 |
| hono-aws-binary-xml |  | treat binary +xml archive media types as binary | **yes** | 2 / 24 | yes | 177.7s | $0.053 |
| nanoid-zero-size-browser |  | 0-size browser customAlphabet | **yes** | 2 / 24 | yes | 253.2s | $0.009 |

**Totals**: 14/16 bugs reproduced (blind: 2/3) · baseline flagged 16/16 · avg wall 156s/item · total est. cost $0.73.

**Honest reading of this table.** (1) The gold set tests *reproduction*: can Faultline generate and execute a test that fails on the buggy state and passes on the fixed state, on a real historical bug it never saw (the fix and its tests are hidden; titles are neutralized; 3 items were blind). Final shipped config (4 personas × 6 attacks = 24 attacks per item, `reasoning_effort: "low"` with a `none` retry, slow-route re-roll, 120s per-persona budget): **14/16 reproduced (blind 2/3)**, median 160s and ~$0.04 per item. The two misses are the `nanoid` CLI-script targets, both hit by partial generation (12 attacks instead of 24 — router variance, disclosed). (2) The single-model-review baseline *also* identifies the known bug in prose on 16/16 of these small pairs (manual review in `eval/results/manual-baseline.json`) — a strong reviewer can spot a reversed single-commit change. Faultline's contribution is therefore not "higher spotting recall" on tiny diffs: it is **proof** — every finding is an executed repro, nothing unverified is reported, and attacks that hit the same bug collapse into one finding (`×N`). On `hono#4293` (real PR, intended widening of accepted inputs): runs focused on the main path report 0 findings (24/24 survived, `run_fd0048d51686`), while some runs surface getter-accessor read-count edge cases (valid TS inputs, arguably noise — `run_98bd8fc11524`; the challenge flow withdrew one such finding in a live test); the prose baseline reported 0 (`eval/results/baseline-clean.json`). The production problem Faultline targets — fabricated findings from prose review — is documented by Doist's engineering write-up (~10–18% fabricated). (3) `baselinePassed=false` on 10 rows means the repo's own suite failed on the fixed ref in our sandbox (environment, e.g. one workspace-link suite in hono: 145/146 files pass) — findings are labeled `unresolved-baseline` in the UI when that happens; verdicts still require differential failure. (4) Cost/wall include all generation + execution; the baseline's cost (~$0.002–0.009) excludes any execution because it never executes anything. (5) LLM attack generation is stochastic: the same PR can yield 0–5 findings across runs; the product only ever reports executed differential failures, so findings are real, but coverage varies.

### Speed ablation — does ultra-fast matter?

`eval/speed.ts` runs the same 4 personas, same prompt, same real diff (24 attacks) on Nexus Auto vs the standard tier (`firerouter` → `deepseek-v4p1-flash-1214`), sequentially:

| Router (3 trials, same prompts/context) | Median wall (24 attacks) | Median tok/s (measured) | Median est. cost |
|---|---|---|---|
| Nexus Auto (`auto`, ultra-fast routing with slow-route re-roll) | **30.1s** (trials: 16.1s / 30.1s / 48.1s) | **856.7** | $0.022 |
| Standard tier (`firerouter`, same dynamic router, no slow-route rejection) | 61.2s (55.2s / 61.7s / 61.2s) | 250.2 | $0.012 |

Ultra-fast routing buys ~2.0× wall speedup and ~3.4× token throughput on this workload (router selection is stochastic: `auto` served a mix of `deepseek-v4p1-flash-1214-ultrafast`, standard `deepseek-v4p1-flash-1214`, and occasionally `glm-5p3-flash`, which is why the product re-rolls slow routes). This is what makes 24 parallel adversarial attacks per PR affordable in an interactive run. Raw: `eval/results/speed.json`.

### Single-shot test-writer baseline — "why not just ask a model to write a failing test?"

`eval/testwriter.ts` asks one model (Nexus Auto, one turn) to write ONE failing test for each of the same 16 pairs (buggy head vs fixed base), then executes it on both snapshots:

| Approach | Bugs reproduced | Failure modes |
|---|---|---|
| Faultline (4 personas, 24 attacks, repair loop, differential filter) | **14 / 16** (blind 2/3) | 2 CLI-script targets (partial generation) |
| Single-shot test writer (1 turn, 1 test, no repair) | **8 / 16** (2/3 blind) | 7 tests errored (didn't run), 1 failed on both refs |

The ensemble + repair loop + differential filter roughly doubles reproduction while keeping findings verified. Raw: `eval/results/testwriter-results.json`.


Re-run it yourself: `pnpm exec tsx eval/run.ts && pnpm exec tsx eval/baseline.ts && pnpm exec tsx eval/report.ts` (uses local git mirrors; set `EVAL_REPO_DIR` if you want a different cache path). Raw per-item results live in `eval/results/`.

## Provenance

- **Built during the hackathon** (Dec 16–20, 2026 window; event window opened Dec 14): the entire product — orchestrator, generation engine, sandbox engine, differential verdict engine, challenge flow, UI, eval harness, docs. Commit history starts at T01 (`git log --oneline`).
- **Reused**: open-source libraries (Next.js, React, Tailwind, openai SDK, e2b SDK, better-sqlite3, tsx), GitHub REST API, public repos as eval data.
- **AI tools**: planned in an agent-assisted discovery process (the planning package is committed in `AGENTS-PLAN/`: BUILD, ARCHITECTURE, DECISIONS, DESIGN, TASKS); the code was written by the coding agent on Nexus Auto (OpenCode harness, Fireworks open models only). No secrets are present in the planning files.
- **Public data**: the eval uses public commit history of `sindresorhus/slugify`, `ai/nanoid`, `jshttp/cookie`, `honojs/hono` (MIT licenses).

## Architecture

![Faultline architecture](docs/architecture.svg)

**Overview**: one Next.js 15 (App Router) process on a single Fly.io machine, an in-process orchestrator with an SSE event bus, SQLite for run records. No queue/Redis/Docker.

**Backend decision (AGENTS.md §9)**: a backend is required — (1) Fireworks/E2B/GitHub keys must stay server-side; (2) runs are 60–180s jobs with progress streaming; (3) GitHub API quota needs a server token; (4) per-run orchestration state. Runtime choice: TypeScript/Node — shared types with the frontend, first-class SDKs, trivial SSE; rejected: Vercel serverless (timeouts), Supabase (no long-job fit), Python/Rust/Go (split types / no benefit at this load).

**Data flow**: PR URL → GitHub REST (3 endpoints, caps) → 3 personas in parallel via `auto` (strict JSON) → dual E2B sandboxes (head + base: clone, install, Node 22, baseline suite gate on base) → each attack run isolated on both refs (concurrency 3, 60s timeout) → one-shot repair on exec error → differential verdicts → root-cause clustering → findings + stats → SSE to UI / share page.

**Key modules**: `src/lib/types.ts` (contracts) · `fireworks.ts` (model layer) · `github.ts` (ingest) · `attacks.ts` (prompts, validation, repair) · `sandbox.ts` (E2B execution) · `differential.ts` (pure verdict engine) · `orchestrator.ts` (state machine, SSE, cleanup) · `store.ts` (SQLite) · `ratelimit.ts` (caps) · `challenge.ts` (challenge flow).

**External services**: Fireworks (runtime models + the build itself via Nexus), E2B (sandboxes), GitHub REST (PR ingest), Fly.io (hosting).

## Running

**Prerequisites**: Node 22+, pnpm 11+, git.

```bash
pnpm install
cp .env.example .env   # fill in FIREWORKS_API_KEY, E2B_API_KEY, optional GITHUB_TOKEN, BASE_URL
pnpm dev               # http://localhost:3000
pnpm test              # 31 unit tests (verdict matrix, prompts, parsers, store, limits)
pnpm typecheck && pnpm lint && pnpm build
pnpm exec tsx scripts/e2e-one-run.ts github.com/honojs/hono/pull/4293   # full pipeline in-process
pnpm exec tsx scripts/spike-models.ts     # model/router probe (writes eval/results/models.json)
pnpm exec tsx eval/run.ts                 # gold-set eval (16 historical bug-fix commits)
pnpm exec tsx eval/baseline.ts            # prose-review baseline on the same pairs
pnpm exec tsx eval/testwriter.ts          # single-shot test-writer baseline
pnpm exec tsx eval/cleanpr.ts             # clean/intent-PR alarm study
pnpm exec tsx eval/speed.ts               # ultra-fast vs standard-tier generation ablation
pnpm exec tsx eval/report.ts              # aggregate -> eval/results/report.json + table.md
```

**Environment variables** (`.env.example`): `FIREWORKS_API_KEY` (server-side only), `E2B_API_KEY`, `GITHUB_TOKEN` (optional, raises GitHub rate limits), `BASE_URL`, `MAX_CONCURRENT_RUNS` (default 4), `RUN_TIMEOUT_MS` (default 300000), `DATA_DIR` (SQLite location, default `./data`), `E2B_TEMPLATE` (default `code-interpreter-v1`).

**Deploy**: Fly.io single machine (`fly.toml`, `Dockerfile`), volume mounted at `/data`, secrets via `fly secrets`. The app scales to zero when idle (`auto_stop_machines = "stop"`, `min_machines_running = 0`, `auto_start_machines = true`): the first request after idle wakes the machine in ~5–6s (measured), warm requests ~0.7s. While any run is active the orchestrator pings its own `/api/health` every 20s so the machine cannot stop mid-run; runs are in-process and the run deadline bounds that keep-alive.

## Demo

- **Deployed application**: `https://faultline-ufb.fly.dev`
- **Demo flow**: paste a public PR URL → watch generation + execution live → open a finding → copy the repro command → (optionally) challenge a finding → share page.
- **Required setup**: none for judges (the app holds server-side keys; `GITHUB_TOKEN` recommended for quota).
- **What to try first**: `github.com/honojs/hono/pull/4293` (the real PR used during development) or any public Node/TS PR with a test script.

## Verification — what is real, what is labeled

| Claim | Status | Evidence |
|---|---|---|
| Model generation, repair, challenge via Fireworks | **Real, live** | `src/lib/fireworks.ts`; per-run served model + measured tok/s stored and shown |
| Attack execution + differential verdicts | **Real, live** | E2B dual sandboxes; every finding has a repro command; `EVIDENCE.md` |
| Gold-set eval numbers | **Measured** | `eval/results/goldset-results.json`, `eval/results/report.json` (re-runnable) |
| Baseline comparison (single-model review) | **Measured**, heuristic+manual flag documented in `eval/results/` | `eval/baseline.ts`, `eval/report.ts` |
| Single-shot test-writer baseline | **Measured** | `eval/testwriter.ts`, `eval/results/testwriter-results.json` |
| Speed ablation (auto vs standard tier) | **Measured** | `eval/speed.ts`, `eval/results/speed.json` |
| Clean/intent-PR alarm study | **Measured** (eval design note disclosed) | `eval/cleanpr.ts`, `eval/results/cleanpr-results.json` |
| Cost figures | **Estimate** (published per-token rates) — labeled "est" in UI | `src/lib/fireworks.ts` price table |
| tok/s | **Measured** from stream deltas (all generated tokens incl. reasoning) | `src/lib/fireworks.ts:154-221` |
| Unit tests | Real (`pnpm test`, 31 tests) | `src/lib/__tests__/` |
| UI demo fixtures | **None** — every run is live; no seeded findings anywhere | — |

## Security and Reliability

See [SECURITY.md](SECURITY.md) for the full review. Highlights:
- Keys never reach the client bundle (grep-verified); sandboxes receive no secrets; generated code executes only in E2B VMs (5-min deadline, killed on done/failed/deadline, orphans reaped at boot).
- Server-side `GITHUB_TOKEN` is used read-only for public PR metadata (file contents come from `raw.githubusercontent.com`, zero API quota); for production, use a fine-grained read-only public-repo PAT.
- Strict PR URL validation (no traversal), sanitized attack file paths, forbidden-import guard on generated tests, prompt-injection hardening (PR text is untrusted data; execution is ground truth).
- Abuse limits: 2 active runs/IP, 4 global, 20 SSE clients, 10 challenges/run, 1 concurrent challenge/finding, PR size caps, `pnpm audit` clean.
- Restart safety: unfinished runs marked failed, orphan sandboxes reaped at boot.
- Failure states: unsupported repos, baseline failures (`unresolved-baseline` label), truncated PRs (visible badge), model drop-out (partial runs disclosed), sandbox install/clone failures surfaced honestly.

## Limitations and Roadmap

**Known limits (honest)**:
- **Scope**: Node/TS repos with a runnable test script (vitest, jest, node:test). CLI-script targets (e.g. a `bin/` entry) and repos whose install needs native toolchains/DBs are out of v1 scope — the run fails with a typed reason rather than guessing.
- **Baseline gate**: if the repo's own suite fails on the base ref, findings are labeled `unresolved-baseline` (attribution uncertain).
- **Public runs, no accounts**: anyone can view run/share pages; do not use private PRs. Rate limits are in-process.
- **Prompt injection**: a malicious PR could try to steer generation; every reported finding still requires a real failing execution, but attack coverage could be affected.
- **Intent-check is heuristic**: the generator excludes behavior the PR title/body says it intends to change (via an `intentCheck` field per attack). On PRs whose intent is vague or unstated, intended changes can still surface as differential failures — we observed this in an exploratory reversed-fix-commit study (`eval/cleanpr.ts`, `eval/results/cleanpr-results.json`); on live PRs with real titles (hono#4293, cookie#300) the verdict was 0 findings.
- **Run latency**: median ~160s per item in the final eval (52–292s; generation overlaps sandbox prep; sandbox install + baseline suite dominate; slow router rolls add variance). Large dependency trees take longer. Truncation caps apply above 30 files / 1,500 lines.
- **Router variance**: Nexus Auto is a per-turn lottery — observed routes include `deepseek-v4p1-flash-1214-ultrafast` (700–2,100 tok/s), standard `deepseek-v4p1-flash-1214` (~300 tok/s) and `glm-5p3-flash` (~80–140 tok/s). Generation rejects known-slow routes and re-rolls (twice) before accepting any route; the JSON retry path uses `reasoning_effort: "none"`; a 120s per-persona budget bounds the worst case. Partial runs are labeled in the HUD (2/16 items in the final eval).
- **Nexus usage cap**: the Nexus plan has a rolling 5-hour usage cap (observed 429 during heavy eval batches). Normal judge traffic is far below it; if the live app returns a 429, wait for the reset window shown in the error or switch to a Pro plan.
- **Sandbox network**: sandboxes need outbound network for npm; generated code is statically barred from network/fs/process imports and runs without secrets in a disposable VM.

**Roadmap**: GitHub Action / CI gating (run on every PR, post findings as checks); multi-language (Python, Go); auto-fix suggestions grounded in the failing repro; richer clustering (embedding-based); team workspaces and billing; a public benchmark built on the eval harness.

## License

MIT (code). Eval data is public commit history of the named OSS repos under their own licenses.
