# ARCHITECTURE.md

## System overview

```
Browser ── Next.js app (App Router, one Node process on Fly.io)
             │  POST /api/runs            → create run (URL validation, rate limit)
             │  GET  /api/runs/:id        → run JSON
             │  GET  /api/runs/:id/events → SSE progress stream
             │  POST /api/runs/:id/findings/:fid/challenge → argue with a finding
             │  GET  /r/:id               → public read-only run page
             ▼
        Orchestrator (in-process async job runner + SSE event bus, SQLite store)
             │
   ┌─────────┼──────────────┬──────────────────┐
   ▼         ▼              ▼                  ▼
 GitHub    Fireworks      E2B (×2)          SQLite
 API       (server-side)  sandboxes:        (run records,
 (octokit,  attack gen ×3  head + base      stats, findings)
 read-only) models; `auto` clone · npm ci ·
 token      repair/chat    baseline · run
            (streaming)    each attack file
```

One process, one machine, no queue/Redis/Docker. Concurrency: max 2 active runs per IP, max 4 globally (in-memory limiter) — the Fly machine and E2B Hobby (10 sandboxes) cover it.

## Components and ownership

| Module (path under `src/lib/`) | Owns |
|---|---|
| `types.ts` | Shared contracts: `Run`, `Attack`, `Finding`, `RunStats`, `SSEEvent` (see "Contracts"). Single source of truth for UI + engine. |
| `fireworks.ts` | Fireworks client (OpenAI SDK, `baseURL https://api.fireworks.ai/inference/v1`, key server-side only). Model IDs + fallbacks (DECISIONS D3). Streaming chat, JSON-mode helpers, per-call token/cost accounting feeding `RunStats`. |
| `github.ts` | Parse PR URL (`owner/repo/pull/N`), fetch PR metadata, unified diff, changed-file contents via octokit. Truncation policy (D6) and typed errors (not found, too large, rate limited). |
| `attacks.ts` | Attack generation: 3 model personas in parallel, strict-JSON output, per-model prompt; repair loop (model `auto`, one retry per attack) triggered by execution errors; emits `attack:*` SSE events. |
| `sandbox.ts` | E2B engine: dual sandboxes (head ref + base ref), template with node+pnpm, git clone (shallow), `npm ci` (or install fallback), baseline test run, isolated per-attack runs with timeout + captured output, kill-on-deadline. |
| `differential.ts` | Pure verdict logic: `(headResult, baseResult) → regression | preexisting | survived | errored` + stats rollup. No I/O — fully unit-tested. |
| `orchestrator.ts` | Run state machine (`queued → fetching → generating → sandbox_prep → baseline → executing → verdicting → done | failed`), parallel phase coordination, SSE event bus, retry policies, run lifecycle (kill sandboxes on error/timeout). |
| `store.ts` | SQLite (`better-sqlite3`, file at `data/faultline.db`): runs, attacks, findings, stats. Simple repository functions; no ORM. |
| `ratelimit.ts` | In-memory per-IP + global run limits; SSE connection cap. |

UI (Next.js App Router, `src/app/`): `/` (landing + create run), `/run/[id]` (live run view), `/r/[id]` (public read-only share page), `/api/*` route handlers. No auth, no accounts (non-goal).

`eval/` (outside the app): gold-set data (`eval/data/goldset.json`), runner (`eval/run.ts` — drives the orchestrator directly), single-model-review baseline (`eval/baseline.ts`), results (`eval/results/*.json`), report generator → README table.

## Data flow (one run)

1. `POST /api/runs {prUrl}` → validate + rate-limit → `Run` created (status `queued`) → orchestrator starts async job → `{runId}` returned.
2. **fetching**: github.ts loads PR meta, diff, changed-file contents; truncation per D6 → SSE `run:status`.
3. **generating**: attacks.ts fans out 3 Fireworks calls (streaming; tok/s measured from stream deltas); each returns ~6 attacks as strict JSON → attacks persisted, SSE `attack:created` per attack. ~18 attacks total (D4).
4. **sandbox_prep**: two E2B sandboxes boot; both clone the repo; head sandbox checks out the PR head SHA, base sandbox the base SHA; `npm ci` + install test runner if missing (D5).
5. **baseline**: base sandbox runs the repo's own test suite (the command from package.json). If baseline fails → run proceeds but every verdict is labeled `preexisting`-ambiguous; surfaced honestly in UI (D7).
6. **executing**: each attack file is written and run **in both sandboxes** (isolated per file, timeout 60s); outputs captured; SSE `attack:update`. Repair loop: attacks that error to run (syntax/import) get one repair call (model `auto`) with the error text, then re-run once.
7. **verdicting**: differential.ts classifies each attack; `Finding`s created for regressions; stats rollup (attacks generated/run, survivors, findings, preexisting, wall ms, tokens in/out, tok/s per model, est. cost) → SSE `finding:new`, `run:done`.
8. Challenge chat: `POST .../challenge` → context = finding + diff + attack + prior turns → model `auto` → either defends (explains with evidence) or launches a focused re-attack (new attack generation constrained to the finding's target) → executes → updates the finding.

## Stack (pinned majors)

- pnpm, TypeScript 5.x, Node 22 (matches local Node 22.14).
- Next.js 15 (App Router, standalone output), React 19.
- Tailwind CSS 4 (tokens via CSS variables in `src/app/globals.css`).
- `openai` SDK (pointed at Fireworks) — no direct fetch for inference.
- `@e2b` (core SDK; shell commands + files), `octokit`, `better-sqlite3`.
- Fonts: Space Grotesk (display), IBM Plex Mono (data/code) via `next/font/google`.
- No other dependencies unless a task names them.

## Directory layout

```
faultline/
  src/app/            # routes + API handlers
    globals.css       # design tokens (DESIGN.md)
    layout.tsx  page.tsx  run/[id]/page.tsx  r/[id]/page.tsx
    api/runs/route.ts  api/runs/[id]/route.ts
    api/runs/[id]/events/route.ts
    api/runs/[id]/findings/[fid]/challenge/route.ts
  src/lib/            # types, fireworks, github, attacks, sandbox, differential, orchestrator, store, ratelimit
  src/components/     # run-view, attack-tile, findings-dock, console, pipeline-rail, hud, challenge-thread
  eval/               # data/, run.ts, baseline.ts, results/, report.ts
  scripts/            # smoke.ts (CI smoke), verify.sh
  public/             # favicon set, og.png
  data/               # faultline.db (gitignored)
  fly.toml  .env.example  README.md  AGENTS-PLAN/ (copy of this build package)
```

## Environment variables (`.env.example` ships names only)

- `FIREWORKS_API_KEY` — server-side only; never reaches the browser.
- `E2B_API_KEY` — server-side only.
- `GITHUB_TOKEN` — read-only, public-repo scope, server-side only (raises rate limits for judge traffic; unauthenticated fallback exists).
- `BASE_URL` — public app URL (share links, OG).
- `MAX_CONCURRENT_RUNS=4`, `RUN_TIMEOUT_MS=300000`.

## Deploy target

Fly.io, single machine (2 vCPU / 4 GB), `fly.toml` with Next standalone build, persistent volume mounted at `/data` for SQLite. Public URL: `<app>.fly.dev` (no domain purchase; links must only stay alive through judging + verification). Deployed early (T21) and kept working; every later task redeploys.

## Model IDs (runtime, all open-weight)

*Amended by T03 spike finding:* the Nexus-plan key accepts only Nexus router IDs via API; direct open-model IDs return 403. With no closed-provider credentials attached to requests, `auto` serves Fireworks-hosted open models only (open-weight-only by construction). The served model is recorded per call (`response.model`) and displayed in the HUD.

| Role | Model ID | Fallback |
|---|---|---|
| Attack generation (3 personas: boundary / contract / chaos) | `auto` (Nexus Auto; currently routes to `deepseek-v4p1-flash-1214-ultrafast` at 1,781–2,218 tok/s measured) | `firerouter` |
| Repair, chat, summaries | `auto` (Nexus Auto) | `firerouter` |

Generation calls use `reasoning_effort: "low"` and `max_tokens: 12000` (runaway reasoning otherwise consumes the budget with zero content — T03 finding). `response_format: json_object` verified working via `auto`. T03 evidence: `eval/results/models.json`.

## Contracts (`src/lib/types.ts`)

```ts
type RunStatus = 'queued'|'fetching'|'generating'|'sandbox_prep'|'baseline'|'executing'|'verdicting'|'done'|'failed';
interface Run { id: string; createdAt: number; prUrl: string; repo: string; prNumber: number;
  headSha: string; baseSha: string; status: RunStatus; error?: string; stats: RunStats; }
interface RunStats { attacksGenerated: number; attacksRun: number; survivors: number;
  findings: number; preexisting: number; wallMs: number; tokensIn: number; tokensOut: number;
  estCostUsd: number; models: { id: string; calls: number; tokensIn: number; tokensOut: number; tokensPerSec: number }[]; }
type AttackPhase = 'generating'|'repairing'|'ready'|'error';
interface Attack { id: string; runId: string; name: string; hypothesis: string; targetFile?: string;
  testFile: string; testCode: string; model: string; phase: AttackPhase;
  head?: ExecResult; base?: ExecResult; verdict?: Verdict; }
interface ExecResult { status: 'pass'|'fail'|'error'; exitCode: number|null; output: string; ms: number; }
type Verdict = 'regression'|'preexisting'|'survived'|'errored';
interface Finding { id: string; runId: string; attackId: string; title: string; severity: 'high'|'medium'|'low';
  hypothesis: string; testCode: string; crashOutput: string; reproCmd: string; originModel: string;
  targetFile?: string; verdict: 'regression'; challenge?: { messages: {role:'user'|'assistant'; text:string}[]; reAttackId?: string }; }
type SSEEvent = { type:'run:status'|'attack:created'|'attack:update'|'log'|'finding:new'|'run:done'|'run:error';
  runId: string; payload: unknown };
```

`reproCmd` shape: `npx faultline-repro <runId> <attackId>` is NOT built (non-goal); instead the repro is the copyable sequence: `git checkout <headSha> && npx vitest run <testFile>` — the finding card shows the exact two commands plus a "download the test file" link (public run page serves the test file content). Honest and runnable.

## Security boundaries

- Fireworks/E2B/GitHub keys: server modules only; never serialized into SSE payloads, run pages, or the store. Run pages render only derived data.
- Sandbox: all model-generated code executes only inside E2B (isolated VM, killed at deadline). No eval of generated code in the app process. No shell interpolation of model output on the host — sandbox commands use fixed strings + file writes.
- Input validation: PR URLs parsed with a strict regex (github.com only); repo/PR integers validated; diff size capped (D6).
- Prompt injection from PR text: system prompts harden against instruction-following from diff content; attacks must be code + hypothesis JSON regardless; execution is ground truth. Disclosed in README.
- Rate limits + run caps + 5-minute hard sandbox deadline bound E2B cost.
