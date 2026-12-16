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
import { registerActiveCounter, releaseRunSlot } from "./ratelimit";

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
  aborted?: boolean;
  prContext?: import("./github").PrContext;
  sandboxes?: { head?: import("./sandbox").ExecSandbox; base?: import("./sandbox").ExecSandbox };
  [key: string]: unknown;
}

export function throwIfAborted(ctx: RunContext): void {
  if (ctx.aborted) throw new Error("run aborted at deadline");
}

export function log(ctx: RunContext, level: LogLine["level"], text: string): void {
  const line: LogLine = { ts: Date.now(), level, text };
  store.insertLog(ctx.run.id, line);
  emit(ctx.run.id, { type: "log", line });
}

export function setStatus(ctx: RunContext, status: Run["status"]): void {
  ctx.run.status = status;
  store.updateRun(ctx.run.id, { status, error: ctx.run.error });
  emit(ctx.run.id, {
    type: "run:status",
    status,
    error: ctx.run.error,
    baselinePassed: ctx.run.baselinePassed,
    baselineSummary: ctx.run.baselineSummary,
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

// Keep the Fly machine awake while any run is active (auto-stop is enabled;
// without this a closed browser tab could let the machine stop mid-run and
// lose in-process state). Stops pinging as soon as the active set is empty.
let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
function ensureKeepAlive(): void {
  const base = process.env.BASE_URL;
  if (!base || keepAliveTimer) return;
  keepAliveTimer = setInterval(() => {
    if (active.size === 0) {
      if (keepAliveTimer) clearInterval(keepAliveTimer);
      keepAliveTimer = null;
      return;
    }
    void fetch(`${base}/api/health`).catch(() => {});
  }, 20_000);
  keepAliveTimer.unref?.();
}

export function startRun(run: Run, ip?: string): void {
  if (active.has(run.id)) return;
  active.add(run.id);
  ensureKeepAlive();
  const ctx: RunContext = { run, stats: { ...EMPTY_STATS, models: [] } };
  const deadline = setTimeout(() => {
    if (active.has(run.id)) {
      ctx.aborted = true;
      failRun(ctx, `run exceeded the ${(timeoutMs / 1000).toFixed(0)}s deadline — sandboxes killed`);
      void killSandboxes(ctx);
    }
  }, timeoutMs);

  void pipeline(ctx)
    .catch((e: unknown) => {
      failRun(ctx, e instanceof Error ? e.message : String(e));
    })
    .finally(async () => {
      clearTimeout(deadline);
      active.delete(run.id);
      if (ip) releaseRunSlot(ip);
      if (active.size === 0 && keepAliveTimer) {
        clearInterval(keepAliveTimer);
        keepAliveTimer = null;
      }
      await killSandboxes(ctx);
    });
}

async function killSandboxes(ctx: RunContext): Promise<void> {
  const s = ctx.sandboxes;
  ctx.sandboxes = undefined;
  await Promise.allSettled([s?.head?.kill(), s?.base?.kill()]);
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

  await phaseFetch(ctx);
  throwIfAborted(ctx);

  // Generation and sandbox prep only both depend on the fetched PR context —
  // run them in parallel (saves ~40–60s of wall time).
  setStatus(ctx, "generating");
  await Promise.all([phaseGenerate(ctx), phaseSandboxPrep(ctx)]);
  throwIfAborted(ctx);

  // Baseline suite (base sandbox) runs in parallel with head-side attack
  // execution (head sandbox is a separate VM — no contention).
  setStatus(ctx, "baseline");
  const attacks = store.getAttacks(ctx.run.id);
  const [, headResults] = await Promise.all([
    phaseBaseline(ctx),
    runHeadSideAttacks(ctx, attacks),
  ]);
  throwIfAborted(ctx);

  setStatus(ctx, "executing");
  await runBaseSideAttacks(ctx, attacks, headResults);
  throwIfAborted(ctx);

  await phaseVerdict(ctx);
  throwIfAborted(ctx);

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
  const pr = ctx.prContext as PrContext;
  log(ctx, "info", `generating attacks — ${GENERATION_ROLES_COUNT()} personas in parallel via Nexus Auto (sandbox prep runs alongside)…`);

  const settled = await Promise.allSettled(
    GENERATION_ROLES.map(async (role) => {
      const t0 = Date.now();
      const { drafts, usage } = await generateAttacksForRole(role, pr);
      return { role, drafts, usage, ms: Date.now() - t0 };
    }),
  );

  let okRoles = 0;
  const failedRoles: string[] = [];
  const handleResult = (i: number, res: PromiseSettledResult<{ role: (typeof GENERATION_ROLES)[number]; drafts: import("./attacks").AttackDraft[]; usage: CallUsage; ms: number }>) => {
    const role = GENERATION_ROLES[i];
    if (res.status === "fulfilled") {
      const { drafts, usage, ms } = res.value;
      addUsage(ctx, usage);
      const attacks = draftsToAttacks(ctx.run.id, role.key, drafts, usage, pr.files.map((f) => f.filename));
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
  };
  for (let i = 0; i < settled.length; i++) handleResult(i, settled[i]);

  // Second chance: if every persona failed (transient empty output), retry once.
  if (okRoles === 0) {
    log(ctx, "warn", "all personas failed — retrying generation once");
    failedRoles.length = 0;
    const retry = await Promise.allSettled(
      GENERATION_ROLES.map(async (role) => {
        const t0 = Date.now();
        const { drafts, usage } = await generateAttacksForRole(role, pr);
        return { role, drafts, usage, ms: Date.now() - t0 };
      }),
    );
    for (let i = 0; i < retry.length; i++) handleResult(i, retry[i]);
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

import {
  ExecSandbox,
  prepareRepo,
  runBaseline,
  runAttack,
} from "./sandbox";
import { classifyAttack, clusterRegressions, makeFinding, rollupStats, summarizeBaseline } from "./differential";
import { repairAttackCode } from "./attacks";

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

async function createSandboxWithRetry(label: string, ctx: RunContext): Promise<ExecSandbox> {
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const sbx = await ExecSandbox.create(600_000);
      log(ctx, "info", `${label} sandbox ${sbx.id} booted`);
      return sbx;
    } catch (e) {
      lastErr = e;
      log(ctx, "warn", `${label} sandbox boot failed (attempt ${attempt}/2): ${String(e).slice(0, 120)}`);
    }
  }
  throw new Error(`${label} sandbox could not boot after retry: ${String(lastErr).slice(0, 200)}`);
}

async function phaseSandboxPrep(ctx: RunContext): Promise<void> {
  const pr = ctx.prContext!;
  log(ctx, "info", `booting dual sandboxes (head + base) for ${pr.repo}…`);

  const [headSbx, baseSbx] = await Promise.all([
    createSandboxWithRetry("head", ctx),
    createSandboxWithRetry("base", ctx),
  ]);
  ctx.sandboxes = { head: headSbx, base: baseSbx };

  const t0 = Date.now();
  const [headPrep, basePrep] = await Promise.all([
    prepareRepo(headSbx, pr.repo, pr.headSha),
    prepareRepo(baseSbx, pr.repo, pr.baseSha),
  ]);
  if (!headPrep.ok) {
    throw new Error(`unsupported: head checkout/install failed — ${headPrep.reason}`);
  }
  if (!basePrep.ok) {
    throw new Error(`unsupported: base checkout/install failed — ${basePrep.reason}`);
  }
  log(
    ctx,
    "info",
    `repo prepared in ${((Date.now() - t0) / 1000).toFixed(1)}s (head install ${(headPrep.installMs / 1000).toFixed(1)}s · base install ${(basePrep.installMs / 1000).toFixed(1)}s)`,
  );
}

async function phaseBaseline(ctx: RunContext): Promise<void> {
  const pr = ctx.prContext!;
  const baseSbx = ctx.sandboxes!.base!;
  log(ctx, "info", `running baseline suite on base ref: ${pr.runner ?? "vitest"} (parallel with head-side attacks)…`);
  const { result, cmd } = await runBaseline(baseSbx, pr.runner);
  ctx.run.baselinePassed = result.status === "pass";
  ctx.run.baselineSummary = summarizeBaseline(result.output) || undefined;
  store.updateRun(ctx.run.id, {
    baselinePassed: ctx.run.baselinePassed,
    baselineSummary: ctx.run.baselineSummary,
  });
  emit(ctx.run.id, {
    type: "run:status",
    status: "baseline",
    baselinePassed: ctx.run.baselinePassed,
    baselineSummary: ctx.run.baselineSummary,
  });
  if (result.status === "pass") {
    log(ctx, "info", `baseline passed in ${(result.ms / 1000).toFixed(1)}s (${cmd})${ctx.run.baselineSummary ? " · " + ctx.run.baselineSummary : ""}`);
  } else {
    log(
      ctx,
      "warn",
      `baseline suite did not pass (${result.status}, ${(result.ms / 1000).toFixed(1)}s${ctx.run.baselineSummary ? " · " + ctx.run.baselineSummary : ""}) — findings will be labeled unresolved-baseline`,
    );
  }
}

const EXEC_CONCURRENCY = 3;

type AttackList = ReturnType<typeof store.getAttacks>;

/** Head-side attack runs (overlapped with the baseline suite). */
async function runHeadSideAttacks(
  ctx: RunContext,
  attacks: AttackList,
): Promise<Map<string, import("./types").ExecResult>> {
  const pr = ctx.prContext!;
  const headSbx = ctx.sandboxes!.head!;
  log(ctx, "info", `executing ${attacks.length} attacks on PR head (concurrency ${EXEC_CONCURRENCY})…`);
  const results = new Map<string, import("./types").ExecResult>();
  await mapLimit(attacks, EXEC_CONCURRENCY, async (attack) => {
    throwIfAborted(ctx);
    results.set(attack.id, await runAttack(headSbx, attack.testFile, attack.testCode, pr.runner));
    return attack;
  });
  return results;
}

/** Base-side runs + repair loop + classification. */
async function runBaseSideAttacks(
  ctx: RunContext,
  attacks: AttackList,
  headResults: Map<string, import("./types").ExecResult>,
): Promise<void> {
  const pr = ctx.prContext!;
  const headSbx = ctx.sandboxes!.head!;
  const baseSbx = ctx.sandboxes!.base!;
  log(ctx, "info", `executing ${attacks.length} attacks on base ref + classifying…`);

  const done = await mapLimit(attacks, EXEC_CONCURRENCY, async (attack) => {
    throwIfAborted(ctx);
    let head = headResults.get(attack.id)!;
    let base = await runAttack(baseSbx, attack.testFile, attack.testCode, pr.runner);

    // Repair loop: attacks that error to run get ONE repair call with the
    // error text, then re-run once on BOTH refs (DECISIONS D11).
    if (head.status === "error" || base.status === "error") {
      const errText = head.status === "error" ? head.output : base.output;
      const repaired = await repairAttackCode(attack, errText, pr.runner);
      if (repaired) {
        addUsage(ctx, repaired.usage);
        attack.testCode = repaired.testCode;
        attack.phase = "repairing";
        store.updateAttack(attack);
        emitAttack(attack, false);
        log(ctx, "info", `repaired: ${attack.name.slice(0, 60)} — re-running`);
        head = await runAttack(headSbx, attack.testFile, attack.testCode, pr.runner);
        base = await runAttack(baseSbx, attack.testFile, attack.testCode, pr.runner);
      }
    }

    attack.head = head;
    attack.base = base;
    attack.verdict = classifyAttack(head, base);
    attack.phase = "ready";
    store.updateAttack(attack);
    emitAttack(attack, false);
    return attack;
  });

  for (const a of done) {
    const tag =
      a.verdict === "regression"
        ? "BROKEN"
        : a.verdict === "survived"
          ? "survived"
          : a.verdict === "preexisting"
            ? "preexisting"
            : "errored";
    log(ctx, "info", `[${tag}] ${a.name.slice(0, 70)} (head ${a.head?.status} · base ${a.base?.status} · ${a.head?.ms ?? "?"}ms)`);
  }
}

async function phaseVerdict(ctx: RunContext): Promise<void> {
  setStatus(ctx, "verdicting");
  const pr = ctx.prContext!;
  const attacks = store.getAttacks(ctx.run.id);
  ctx.stats = rollupStats(attacks, ctx.stats);

  const unresolvedBaseline = ctx.run.baselinePassed === false;
  // Collapse duplicate regressions by root-cause signature: one finding per bug.
  const clusters = clusterRegressions(attacks);
  for (const { representative, duplicates } of clusters) {
    const f = makeFinding(ctx.run.id, pr.headSha, representative, pr.runner, unresolvedBaseline);
    if (duplicates > 1) f.duplicateCount = duplicates;
    store.insertFinding(f, Date.now());
    emitFinding(f);
  }
  if (clusters.length > 0 && clusters.some((c) => c.duplicates > 1)) {
    log(ctx, "info", `clustered ${ctx.stats.findings} regression attacks into ${clusters.length} distinct root causes`);
  }
  persistStats(ctx);
  log(
    ctx,
    "info",
    `verdicts: ${ctx.stats.findings} broken · ${ctx.stats.survivors} survived · ${ctx.stats.preexisting} preexisting · ${ctx.stats.errored} errored`,
  );
}

// ---- boot cleanup (restart safety) ----
const BOOT_FLAG = "__faultline_boot_cleanup__";
const g = globalThis as unknown as Record<string, boolean>;
if (!g[BOOT_FLAG]) {
  g[BOOT_FLAG] = true;
  try {
    const stale = store.failStaleRuns("server restarted mid-run — run did not finish");
    if (stale > 0) console.log(`[faultline] marked ${stale} stale run(s) failed after restart`);
  } catch {
    // store not ready
  }
  void import("./sandbox")
    .then((m) => m.reapOrphanSandboxes())
    .then((n) => {
      if (n > 0) console.log(`[faultline] reaped ${n} orphaned sandbox(es) at boot`);
    })
    .catch(() => {});
}
