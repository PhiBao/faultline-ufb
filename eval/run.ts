// Gold-set eval runner: for each historical bug-fix commit, build the
// differential pair (head=buggy, base=fixed), generate attacks, execute them
// on both snapshots, and record whether the known bug was reproduced.
// "Reproduced" = a generated attack fails on the buggy state and passes on
// the fixed state. Writes eval/results/goldset-results.json incrementally.
//
// Usage: pnpm exec tsx eval/run.ts [itemId ...]

import "dotenv/config";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { buildPairContext } from "./context";
import { GENERATION_ROLES, type CallUsage } from "../src/lib/fireworks";
import { generateAttacksForRole, draftsToAttacks, repairAttackCode } from "../src/lib/attacks";
import { ExecSandbox, prepareRepo, runBaseline, runAttack } from "../src/lib/sandbox";
import { classifyAttack, clusterRegressions, crashSignature } from "../src/lib/differential";
import type { Attack } from "../src/lib/types";

interface GoldItem {
  id: string;
  repo: string;
  fixSha: string;
  blind: boolean;
  note: string;
}

const RESULTS_PATH = "eval/results/goldset-results.json";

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

async function runItem(item: GoldItem) {
  const t0 = Date.now();
  const pr = await buildPairContext(item.repo, item.fixSha);
  const buggySha = pr.headSha;
  const fixedSha = pr.baseSha;

  // generation (3 personas in parallel)
  const settled = await Promise.allSettled(GENERATION_ROLES.map((r) => generateAttacksForRole(r, pr)));
  const attacks: Attack[] = [];
  let cost = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  const served = new Set<string>();
  let peakTokPerSec = 0;
  const generationErrors: { role: string; error: string }[] = [];
  for (let i = 0; i < settled.length; i++) {
    const res = settled[i];
    if (res.status !== "fulfilled") {
      generationErrors.push({ role: GENERATION_ROLES[i].key, error: String(res.reason).slice(0, 300) });
      continue;
    }
    const role = GENERATION_ROLES[i];
    const u: CallUsage = res.value.usage;
    cost += u.estCostUsd;
    tokensIn += u.tokensIn;
    tokensOut += u.tokensOut;
    if (u.servedModel) served.add(u.servedModel);
    if (u.tokPerSec) peakTokPerSec = Math.max(peakTokPerSec, u.tokPerSec);
    attacks.push(...draftsToAttacks(item.id, role.key, res.value.drafts, u, pr.files.map((f) => f.filename)));
  }
  if (attacks.length === 0) throw new Error(`no attacks generated: ${generationErrors.map((g) => g.role + "=" + g.error).join(" | ").slice(0, 350)}`);

  // dual sandboxes: head = buggy, base = fixed
  const [headSbx, baseSbx] = await Promise.all([ExecSandbox.create(600_000), ExecSandbox.create(600_000)]);
  let baselinePassed: boolean | null = null;
  try {
    const [hp, bp] = await Promise.all([
      prepareRepo(headSbx, item.repo, buggySha),
      prepareRepo(baseSbx, item.repo, fixedSha),
    ]);
    if (!hp.ok || !bp.ok) throw new Error(`prep failed: ${!hp.ok ? hp.reason : ""} ${!bp.ok ? bp.reason : ""}`);

    const baseRes = await runBaseline(baseSbx, pr.runner);
    baselinePassed = baseRes.result.status === "pass";

    await mapLimit(attacks, 3, async (a) => {
      let head = await runAttack(headSbx, a.testFile, a.testCode, pr.runner);
      let base = await runAttack(baseSbx, a.testFile, a.testCode, pr.runner);
      if (head.status === "error" || base.status === "error") {
        const errText = head.status === "error" ? head.output : base.output;
        const repaired = await repairAttackCode(a, errText, pr.runner);
        if (repaired) {
          cost += repaired.usage.estCostUsd;
          tokensIn += repaired.usage.tokensIn;
          tokensOut += repaired.usage.tokensOut;
          if (repaired.usage.servedModel) served.add(repaired.usage.servedModel);
          a.testCode = repaired.testCode;
          head = await runAttack(headSbx, a.testFile, a.testCode, pr.runner);
          base = await runAttack(baseSbx, a.testFile, a.testCode, pr.runner);
        }
      }
      a.head = head;
      a.base = base;
      a.verdict = classifyAttack(head, base);
      return a;
    });
  } finally {
    await Promise.allSettled([headSbx.kill(), baseSbx.kill()]);
  }

  const clusters = clusterRegressions(attacks);
  const runnable = attacks.filter((a) => a.head?.status !== "error" && a.base?.status !== "error").length;
  const errorSamples = attacks
    .filter((a) => a.head?.status === "error" || a.base?.status === "error")
    .slice(0, 3)
    .map((a) => ({ name: a.name, head: a.head?.output.slice(-1500), base: a.base?.output.slice(-300) }));
  return {
    id: item.id,
    repo: item.repo,
    fixSha: item.fixSha,
    blind: item.blind,
    note: item.note,
    reproduced: clusters.length > 0,
    regressionAttacks: attacks.filter((a) => a.verdict === "regression").length,
    clusters: clusters.map((c) => ({
      title: c.representative.name,
      duplicates: c.duplicates,
      signature: crashSignature(c.representative.head!.output),
      crashHead: c.representative.head!.output.slice(-400),
      testFile: c.representative.testFile,
    })),
    counts: {
      generated: attacks.length,
      runnable,
      survived: attacks.filter((a) => a.verdict === "survived").length,
      preexisting: attacks.filter((a) => a.verdict === "preexisting").length,
      errored: attacks.filter((a) => a.verdict === "errored").length,
    },
    baselinePassed,
    errorSamples,
    servedModels: [...served],
    peakTokPerSec: Number(peakTokPerSec.toFixed(1)),
    costUsd: Number(cost.toFixed(5)),
    tokensIn,
    tokensOut,
    wallMs: Date.now() - t0,
  };
}

async function main() {
  const gold = JSON.parse(readFileSync("eval/data/goldset.json", "utf8")) as { items: GoldItem[] };
  const filter = process.argv.slice(2);
  const items = filter.length ? gold.items.filter((i) => filter.includes(i.id)) : gold.items;

  mkdirSync("eval/results", { recursive: true });
  const existing: { items: Record<string, unknown> } = existsSync(RESULTS_PATH)
    ? JSON.parse(readFileSync(RESULTS_PATH, "utf8"))
    : { items: {} };

  await mapLimit(items, 2, async (item) => {
    try {
      const r = await runItem(item);
      existing.items[r.id] = r;
      writeFileSync(RESULTS_PATH, JSON.stringify(existing, null, 2));
      console.log(
        `${r.reproduced ? "REPRODUCED" : "no"}  ${r.id.padEnd(28)} clusters=${r.clusters.length} attacks=${r.counts.generated} runnable=${r.counts.runnable} surv=${r.counts.survived} pre=${r.counts.preexisting} err=${r.counts.errored} wall=${(r.wallMs / 1000).toFixed(0)}s cost=$${r.costUsd} tok/s=${r.peakTokPerSec} baseSuite=${r.baselinePassed}`,
      );
    } catch (e) {
      existing.items[item.id] = { id: item.id, error: String(e).slice(0, 400) };
      writeFileSync(RESULTS_PATH, JSON.stringify(existing, null, 2));
      console.log(`ERROR  ${item.id.padEnd(28)} ${String(e).slice(0, 200)}`);
    }
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
