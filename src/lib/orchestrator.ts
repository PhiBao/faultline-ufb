// Run orchestrator: the state machine + SSE event bus.
// T05 ships the plumbing with clearly-marked stub phases; the real phase
// implementations land in T06 (fetch), T07 (generate), T08/T09 (execute +
// verdict), integrated in T10. Stubs NEVER fabricate attacks or findings —
// they only advance status and log, and end the run in an honest failure.

import {
  EMPTY_STATS,
  type Attack,
  type Finding,
  type LogLine,
  type Run,
  type RunStats,
  type SSEEvent,
} from "./types";
import * as store from "./store";
import { registerActiveCounter } from "./ratelimit";

// ---- SSE bus (in-process) ----

type Listener = (event: SSEEvent) => void;
const listeners = new Map<string, Set<Listener>>();

export function subscribe(runId: string, fn: Listener): () => void {
  let set = listeners.get(runId);
  if (!set) {
    set = new Set();
    listeners.set(runId, set);
  }
  set.add(fn);
  return () => {
    set.delete(fn);
    if (set.size === 0) listeners.delete(runId);
  };
}

export function emit(runId: string, event: SSEEvent): void {
  const set = listeners.get(runId);
  if (!set) return;
  for (const fn of set) {
    try {
      fn(event);
    } catch {
      // a dead SSE client must not break the pipeline
    }
  }
}

// ---- shared per-run context used by the real phase implementations ----

export interface RunContext {
  run: Run;
  stats: RunStats;
  // phase implementations attach their outputs here (T06+):
  // prContext?: PrContext  (github.ts)
  // sandboxes?: ...        (sandbox.ts)
  [key: string]: unknown;
}

export function log(ctx: RunContext, level: LogLine["level"], text: string): void {
  const line: LogLine = { ts: Date.now(), level, text };
  store.insertLog(ctx.run.id, line);
  emit(ctx.run.id, { type: "log", line });
}

export function setStatus(ctx: RunContext, status: Run["status"]): void {
  ctx.run.status = status;
  store.updateRun(ctx.run.id, { status });
  emit(ctx.run.id, {
    type: "run:status",
    status,
    error: ctx.run.error,
    baselinePassed: ctx.run.baselinePassed,
    truncated: ctx.run.truncated,
  });
}

export function persistStats(ctx: RunContext): void {
  store.updateRun(ctx.run.id, { stats: ctx.stats });
  emit(ctx.run.id, { type: "stats", stats: ctx.stats });
}

export function emitAttack(attack: Attack, isNew: boolean): void {
  emit(attack.runId, { type: isNew ? "attack:created" : "attack:update", attack });
}

export function emitFinding(finding: Finding): void {
  emit(finding.runId, { type: "finding:new", finding });
}

// ---- lifecycle ----

registerActiveCounter(() => store.activeRunCount());

const timeoutMs = Number(process.env.RUN_TIMEOUT_MS ?? 300_000);

const active = new Set<string>();

export function startRun(run: Run): void {
  if (active.has(run.id)) return;
  active.add(run.id);
  const ctx: RunContext = { run, stats: { ...EMPTY_STATS, models: [] } };
  const deadline = setTimeout(() => {
    if (active.has(run.id)) {
      failRun(ctx, `run exceeded the ${(timeoutMs / 1000).toFixed(0)}s deadline — sandboxes killed`);
    }
  }, timeoutMs);

  void pipeline(ctx)
    .catch((e: unknown) => {
      failRun(ctx, e instanceof Error ? e.message : String(e));
    })
    .finally(() => {
      clearTimeout(deadline);
      active.delete(run.id);
    });
}

function failRun(ctx: RunContext, message: string): void {
  ctx.run.error = message;
  setStatus(ctx, "failed");
  persistStats(ctx);
  log(ctx, "error", message);
  emit(ctx.run.id, { type: "run:error", error: message });
}

// ---- the pipeline state machine ----

async function pipeline(ctx: RunContext): Promise<void> {
  const t0 = Date.now();
  log(ctx, "info", `faultline run started — ${ctx.run.prUrl}`);

  await phaseFetch(ctx); // T06 wires the real GitHub ingest
  await phaseGenerate(ctx); // T07 wires attack generation
  await phaseSandboxPrep(ctx); // T08 wires E2B sandboxes
  await phaseBaseline(ctx); // T08 wires the baseline gate
  await phaseExecute(ctx); // T08 wires per-attack execution
  await phaseVerdict(ctx); // T09 wires differential verdicts

  ctx.stats.wallMs = Date.now() - t0;
  persistStats(ctx);
  setStatus(ctx, "done");
  const run = store.getRun(ctx.run.id);
  if (run) emit(ctx.run.id, { type: "run:done", run });
  log(ctx, "info", `run finished in ${(ctx.stats.wallMs / 1000).toFixed(1)}s`);
}

// ---- real phases (wired incrementally in T06–T10) ----

import { fetchPrContext, GithubError, type PrContext } from "./github";

async function phaseFetch(ctx: RunContext): Promise<void> {
  setStatus(ctx, "fetching");
  log(ctx, "info", `fetching PR context for ${ctx.run.repo}#${ctx.run.prNumber}…`);
  const [owner, name] = ctx.run.repo.split("/");
  try {
    const pr: PrContext = await fetchPrContext(owner, name, ctx.run.prNumber);
    ctx.prContext = pr;
    ctx.run.headSha = pr.headSha;
    ctx.run.baseSha = pr.baseSha;
    ctx.run.truncated = pr.truncated;
    store.updateRun(ctx.run.id, {
      headSha: pr.headSha,
      baseSha: pr.baseSha,
      truncated: pr.truncated,
    });
    log(
      ctx,
      "info",
      `PR "${pr.title.slice(0, 80)}" · ${pr.files.length}/${pr.totalFiles} files · ${pr.totalDiffLines} diff lines${pr.truncated ? " · TRUNCATED (D6 caps)" : ""} · runner=${pr.runner ?? "unknown"}`,
    );
    if (!pr.runner) {
      throw new GithubError(
        "unsupported",
        "this repo has no recognizable test runner (vitest / jest / node:test) — out of v1 scope",
      );
    }
    if (!pr.testScript) {
      throw new GithubError(
        "unsupported",
        "this repo's package.json has no test script — out of v1 scope (Faultline needs a baseline suite to verify against)",
      );
    }
  } catch (e) {
    if (e instanceof GithubError) throw new Error(`${e.code}: ${e.message}`);
    throw e;
  }
}

import { GENERATION_ROLES, type CallUsage } from "./fireworks";
import { generateAttacksForRole, draftsToAttacks } from "./attacks";

/** Merge a Fireworks call's usage into the run stats. */
export function addUsage(ctx: RunContext, u: CallUsage): void {
  ctx.stats.tokensIn += u.tokensIn;
  ctx.stats.tokensOut += u.tokensOut;
  ctx.stats.estCostUsd += u.estCostUsd;
  const id = u.servedModel ?? u.modelId;
  const cur = ctx.stats.models.find((m) => m.id === id);
  if (cur) {
    cur.calls += 1;
    cur.tokensIn += u.tokensIn;
    cur.tokensOut += u.tokensOut;
    cur.ms += u.msTotal;
    cur.tokPerSec = u.tokPerSec ?? cur.tokPerSec;
    cur.estCostUsd += u.estCostUsd;
  } else {
    ctx.stats.models.push({
      id,
      calls: 1,
      tokensIn: u.tokensIn,
      tokensOut: u.tokensOut,
      ms: u.msTotal,
      tokPerSec: u.tokPerSec,
      estCostUsd: u.estCostUsd,
    });
  }
}

async function phaseGenerate(ctx: RunContext): Promise<void> {
  setStatus(ctx, "generating");
  const pr = ctx.prContext as PrContext;
  log(ctx, "info", `generating attacks — ${GENERATION_ROLES_COUNT()} personas in parallel via Nexus Auto…`);

  const settled = await Promise.allSettled(
    GENERATION_ROLES.map(async (role) => {
      const t0 = Date.now();
      const { drafts, usage } = await generateAttacksForRole(role, pr);
      return { role, drafts, usage, ms: Date.now() - t0 };
    }),
  );

  let okRoles = 0;
  const failedRoles: string[] = [];
  for (let i = 0; i < settled.length; i++) {
    const role = GENERATION_ROLES[i];
    const res = settled[i];
    if (res.status === "fulfilled") {
      const { drafts, usage, ms } = res.value;
      addUsage(ctx, usage);
      const attacks = draftsToAttacks(ctx.run.id, role.key, drafts, usage);
      for (const a of attacks) {
        store.insertAttack(a, Date.now());
        emitAttack(a, true);
      }
      ctx.stats.attacksGenerated += attacks.length;
      okRoles++;
      log(
        ctx,
        "info",
        `${role.key}: ${attacks.length} attacks in ${(ms / 1000).toFixed(1)}s · served ${usage.servedModel ?? "?"} · ${usage.tokPerSec ?? "?"} tok/s`,
      );
    } else {
      failedRoles.push(role.key);
      log(ctx, "warn", `${role.key}: generation failed — ${String(res.reason).slice(0, 200)}`);
    }
  }

  persistStats(ctx);
  if (okRoles === 0) {
    throw new Error("all attack-generation personas failed — nothing to execute");
  }
  if (failedRoles.length > 0) {
    log(ctx, "warn", `partial generation: ${okRoles}/${GENERATION_ROLES.length} personas (${failedRoles.join(", ")} dropped out — shown in HUD)`);
  }
}

function GENERATION_ROLES_COUNT(): number {
  return GENERATION_ROLES.length;
}

async function phaseSandboxPrep(ctx: RunContext): Promise<void> {
  setStatus(ctx, "sandbox_prep");
  // STUB(T08): E2B dual sandboxes in src/lib/sandbox.ts
  throw new Error("engine not wired yet: sandbox prep lands in T08");
}

async function phaseBaseline(ctx: RunContext): Promise<void> {
  setStatus(ctx, "baseline");
  // STUB(T08): baseline test gate
  throw new Error("engine not wired yet: baseline gate lands in T08");
}

async function phaseExecute(ctx: RunContext): Promise<void> {
  setStatus(ctx, "executing");
  // STUB(T08): per-attack isolated execution + repair loop
  throw new Error("engine not wired yet: execution lands in T08");
}

async function phaseVerdict(ctx: RunContext): Promise<void> {
  setStatus(ctx, "verdicting");
  // STUB(T09): differential verdicts in src/lib/differential.ts
  throw new Error("engine not wired yet: verdicts land in T09");
}
