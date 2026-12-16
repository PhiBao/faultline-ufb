// Baseline 2: single-shot test writer. One model turn asked to write ONE
// failing test for the same differential pair (buggy head vs fixed base),
// then executed on both snapshots. Measures recall and failure modes vs
// Faultline's 4-persona ensemble (18-24 attacks + differential filter).
// Usage: pnpm exec tsx eval/testwriter.ts [itemId ...]

import "dotenv/config";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { buildPairContext } from "./context";
import { REASONING_MODEL, callJsonWithFallback } from "../src/lib/fireworks";
import { ExecSandbox, prepareRepo, runAttack } from "../src/lib/sandbox";
import { classifyAttack } from "../src/lib/differential";

interface GoldItem {
  id: string;
  repo: string;
  fixSha: string;
  blind: boolean;
  note: string;
}

interface Draft {
  testFile: string;
  testCode: string;
}

function validate(parsed: unknown): Draft {
  const o = parsed as Record<string, unknown>;
  if (typeof o.testCode !== "string" || !/test\s*\(|it\s*\(/.test(o.testCode)) {
    throw new Error("testCode must contain a test()/it() call");
  }
  return { testFile: String(o.testFile ?? "tw.faultline.test.ts"), testCode: o.testCode };
}

const RESULTS_PATH = "eval/results/testwriter-results.json";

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
  const blocks = pr.files
    .map(
      (f) =>
        `### ${f.filename}\n--- BEFORE (base) ---\n${f.baseContent ?? "(unavailable)"}\n--- AFTER (head) ---\n${f.content ?? "(unavailable)"}`,
    )
    .join("\n\n");
  const { data: draft, usage } = await callJsonWithFallback(
    REASONING_MODEL,
    {
      messages: [
        {
          role: "system",
          content:
            "You are a senior test engineer. You are given the full contents of files BEFORE (base) and AFTER (head) a change. " +
            "Write ONE complete runnable test file that FAILS on the AFTER (head) state and PASSES on the BEFORE (base) state, exposing the concrete behavioral regression the change introduces. " +
            "Use only valid inputs for the declared types. Import the module under test with a relative path from the test file's directory (no extension). " +
            'Respond ONLY with JSON: {"testFile": string, "testCode": string}.',
        },
        {
          role: "user",
          content: `Files changed: ${pr.files.map((f) => f.filename).join(", ")}\n\n${blocks}\n\nWrite one failing test file as JSON.`,
        },
      ],
      maxTokens: 12000,
      temperature: 0.3,
      reasoningEffort: "low",
    },
    validate,
  );

  const dir = pr.files[0].filename.includes("/")
    ? pr.files[0].filename.slice(0, pr.files[0].filename.lastIndexOf("/"))
    : "";
  const testFile = `${dir ? dir + "/" : ""}single-shot-tw.faultline.test.ts`;

  const [headSbx, baseSbx] = await Promise.all([ExecSandbox.create(600_000), ExecSandbox.create(600_000)]);
  let head, base;
  try {
    const [hp, bp] = await Promise.all([
      prepareRepo(headSbx, item.repo, pr.headSha),
      prepareRepo(baseSbx, item.repo, pr.baseSha),
    ]);
    if (!hp.ok || !bp.ok) throw new Error(`prep failed: ${!hp.ok ? hp.reason : ""} ${!bp.ok ? bp.reason : ""}`);
    [head, base] = await Promise.all([
      runAttack(headSbx, testFile, draft.testCode, pr.runner),
      runAttack(baseSbx, testFile, draft.testCode, pr.runner),
    ]);
  } finally {
    await Promise.allSettled([headSbx.kill(), baseSbx.kill()]);
  }
  const verdict = classifyAttack(head, base);
  return {
    id: item.id,
    reproduced: verdict === "regression",
    verdict,
    headStatus: head.status,
    baseStatus: base.status,
    servedModel: usage.servedModel,
    tokPerSec: usage.tokPerSec,
    costUsd: Number(usage.estCostUsd.toFixed(5)),
    wallMs: Date.now() - t0,
    crashTail: head.output.slice(-250),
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
      existing.items[item.id] = r;
      writeFileSync(RESULTS_PATH, JSON.stringify(existing, null, 2));
      console.log(
        `${r.reproduced ? "REPRODUCED" : "no"}  ${item.id.padEnd(28)} verdict=${r.verdict} head=${r.headStatus} base=${r.baseStatus} wall=${(r.wallMs / 1000).toFixed(0)}s $${r.costUsd} served=${r.servedModel}`,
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
