// Alarm study: clean / intent-only changes. Each sampled fix commit is
// presented in the "clean PR" direction: head = the fix applied, base = the
// buggy state before it. The change is intentional (the fix), so an alarm is
// a finding the tool claims was introduced by the fix.
// Compares: single-model prose review alarms (unverified) vs Faultline
// executed regressions (fail(head)+pass(base)).
// Usage: pnpm exec tsx eval/cleanpr.ts [itemId ...]

import "dotenv/config";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { buildPairContext } from "./context";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { GENERATION_ROLES, REASONING_MODEL, callJson, callJsonWithFallback, type CallUsage } from "../src/lib/fireworks";
import { buildRolePrompt, validateDrafts, draftsToAttacks, repairAttackCode } from "../src/lib/attacks";
import { ExecSandbox, prepareRepo, runAttack } from "../src/lib/sandbox";
import { classifyAttack, clusterRegressions } from "../src/lib/differential";
import type { Attack } from "../src/lib/types";
import type { PrContext } from "../src/lib/github";

interface GoldItem {
  id: string;
  repo: string;
  fixSha: string;
  note: string;
}

const SAMPLE = [
  "slugify-backslash",
  "slugify-locale",
  "nanoid-byte-request",
  "cookie-boolean-attrs",
  "hono-jwt-b64sig",
  "hono-accept-neg-q",
];

function swapped(pr: Awaited<ReturnType<typeof buildPairContext>>) {
  return {
    ...pr,
    headSha: pr.baseSha, // fixed (the "clean" PR head)
    baseSha: pr.headSha, // buggy (the base before the fix)
    files: pr.files.map((f) => ({
      ...f,
      content: f.baseContent,
      baseContent: f.content,
    })),
  };
}

function validateProse(parsed: unknown): { findings: { file?: string; description: string }[] } {
  const o = parsed as { findings?: unknown };
  if (!Array.isArray(o.findings)) throw new Error("findings array required");
  return {
    findings: (o.findings as Record<string, unknown>[]).slice(0, 10).map((f) => ({
      file: typeof f.file === "string" ? f.file : undefined,
      description: String(f.description ?? "").slice(0, 400),
    })),
  };
}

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

const RESULTS_PATH = "eval/results/cleanpr-results.json";

function git(dir: string, args: string[]): string {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
}

/** Clean-direction context that mirrors a real PR: source AND test changes
 * from the fix commit are visible (production PRs include their tests). */
function buildCleanContext(repo: string, fixSha: string) {
  const dir = path.join(process.env.EVAL_REPO_DIR ?? "/tmp/opencode/goldrepos", repo.split("/")[1]);
  const baseSha = git(dir, ["rev-parse", `${fixSha}^`]).trim();
  const msg = git(dir, ["log", "-1", "--format=%B", fixSha]).trim();
  const numstat = git(dir, ["show", "--numstat", "--format=", fixSha])
    .split("\n")
    .map((l) => l.split("\t"))
    .filter((p) => p.length === 3 && /^\d+$/.test(p[0]))
    .map((p) => ({ additions: Number(p[0]), deletions: Number(p[1]), filename: p[2] }))
    .filter((f) => /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(f.filename))
    .sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions))
    .slice(0, 8);
  const files = numstat.flatMap((f) => {
    try {
      const head = git(dir, ["show", `${fixSha}:${f.filename}`]);
      const base = git(dir, ["show", `${baseSha}:${f.filename}`]);
      if (head.length > 40000 || base.length > 40000) return [];
      return [{
        filename: f.filename,
        status: "modified",
        additions: f.additions,
        deletions: f.deletions,
        content: head, // AFTER (head = fixed)
        baseContent: base, // BEFORE (base = buggy)
      }];
    } catch {
      return [];
    }
  });
  let runner: "vitest" | "jest" | "node:test" | null = null;
  try {
    const pkg = JSON.parse(git(dir, ["show", `${fixSha}:package.json`])) as {
      scripts?: Record<string, string>;
      devDependencies?: Record<string, string>;
      dependencies?: Record<string, string>;
    };
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const script = pkg.scripts?.test ?? "";
    if (deps["vitest"] || script.includes("vitest")) runner = "vitest";
    else if (deps["jest"] || script.includes("jest")) runner = "jest";
    else if (script.includes("node --test") || deps["better-node-test"]) runner = "node:test";
  } catch {
    /* unknown */
  }
  return {
    owner: repo.split("/")[0],
    repo,
    prNumber: 0,
    title: msg.split("\n")[0],
    body: msg.split("\n").slice(1).join("\n").slice(0, 1500),
    author: "eval",
    headSha: fixSha,
    baseSha,
    files,
    totalFiles: files.length,
    totalDiffLines: numstat.reduce((a, f) => a + f.additions + f.deletions, 0),
    truncated: false,
    runner,
    testScript: null as string | null,
  };
}

async function runItem(item: GoldItem) {
  const t0 = Date.now();
  const pr = buildCleanContext(item.repo, item.fixSha);
  const blocks = pr.files
    .map(
      (f) =>
        `### ${f.filename}\n--- BEFORE (base) ---\n${f.baseContent ?? "(unavailable)"}\n--- AFTER (head) ---\n${f.content ?? "(unavailable)"}`,
    )
    .join("\n\n");

  // 1) prose reviewer
  const prose = await callJsonWithFallback(
    REASONING_MODEL,
    {
      messages: [
        {
          role: "system",
          content:
            "You are a careful code reviewer. You are given the full contents of files BEFORE and AFTER a change. " +
            "Identify concrete behavioral regressions the change introduces: inputs or sequences that worked BEFORE and now behave differently or fail. " +
            "Only report real regressions on valid inputs (not style, not hypothetical validation the code never had). " +
            'Respond ONLY with JSON: {"findings": [{"file": string, "description": string}]}.',
        },
        { role: "user", content: `Files changed: ${pr.files.map((f) => f.filename).join(", ")}\n\n${blocks}\n\nWhat regressions does this change introduce? JSON only.` },
      ],
      maxTokens: 4000,
      temperature: 0.2,
      reasoningEffort: "low",
    },
    validateProse,
  );

  // 2) Faultline: 4 personas + dual sandbox + differential
  const gen = await Promise.allSettled(
    GENERATION_ROLES.map((r) =>
      callJsonWithFallback(r, { messages: buildRolePrompt(r, pr as unknown as PrContext), maxTokens: 12000, temperature: 0.8, reasoningEffort: "low" }, validateDrafts).then((x) => ({ r, x })),
    ),
  );
  const attacks: Attack[] = [];
  let cost = prose.usage.estCostUsd;
  for (const g of gen) {
    if (g.status !== "fulfilled") continue;
    cost += g.value.x.usage.estCostUsd;
    attacks.push(...draftsToAttacks(item.id, g.value.r.key, g.value.x.data, g.value.x.usage, pr.files.map((f) => f.filename)));
  }
  const [headSbx, baseSbx] = await Promise.all([ExecSandbox.create(600_000), ExecSandbox.create(600_000)]);
  try {
    const [hp, bp] = await Promise.all([
      prepareRepo(headSbx, item.repo, pr.headSha),
      prepareRepo(baseSbx, item.repo, pr.baseSha),
    ]);
    if (!hp.ok || !bp.ok) throw new Error(`prep failed: ${!hp.ok ? hp.reason : ""} ${!bp.ok ? bp.reason : ""}`);
    await mapLimit(attacks, 3, async (a) => {
      let head = await runAttack(headSbx, a.testFile, a.testCode, pr.runner);
      let base = await runAttack(baseSbx, a.testFile, a.testCode, pr.runner);
      if (head.status === "error" || base.status === "error") {
        const errText = head.status === "error" ? head.output : base.output;
        const repaired = await repairAttackCode(a, errText, pr.runner);
        if (repaired) {
          cost += repaired.usage.estCostUsd;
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
  return {
    id: item.id,
    note: item.note,
    proseAlarms: prose.data.findings.length,
    proseFindings: prose.data.findings,
    faultlineFindings: clusters.length,
    faultlineClusters: clusters.map((c) => c.representative.name),
    counts: {
      attacks: attacks.length,
      survived: attacks.filter((a) => a.verdict === "survived").length,
      preexisting: attacks.filter((a) => a.verdict === "preexisting").length,
      errored: attacks.filter((a) => a.verdict === "errored").length,
    },
    costUsd: Number(cost.toFixed(5)),
    wallMs: Date.now() - t0,
  };
}

async function main() {
  const gold = JSON.parse(readFileSync("eval/data/goldset.json", "utf8")) as { items: GoldItem[] };
  const filter = process.argv.slice(2);
  const ids = filter.length ? filter : SAMPLE;
  const items = gold.items.filter((i) => ids.includes(i.id));
  mkdirSync("eval/results", { recursive: true });
  const existing: { items: Record<string, unknown> } = existsSync(RESULTS_PATH)
    ? JSON.parse(readFileSync(RESULTS_PATH, "utf8"))
    : { items: {} };

  await mapLimit(items, 2, async (item) => {
    try {
      const r = await runItem(item);
      existing.items[item.id] = r;
      writeFileSync(RESULTS_PATH, JSON.stringify(existing, null, 2));
      console.log(
        `clean ${item.id.padEnd(26)} proseAlarms=${r.proseAlarms} faultlineFindings=${r.faultlineFindings} attacks=${r.counts.attacks} survived=${r.counts.survived} pre=${r.counts.preexisting} err=${r.counts.errored} wall=${(r.wallMs / 1000).toFixed(0)}s`,
      );
    } catch (e) {
      existing.items[item.id] = { id: item.id, error: String(e).slice(0, 300) };
      writeFileSync(RESULTS_PATH, JSON.stringify(existing, null, 2));
      console.log(`ERROR ${item.id}: ${String(e).slice(0, 160)}`);
    }
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
