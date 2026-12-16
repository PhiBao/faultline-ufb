// Baseline comparison: single-model review (opinions only, no execution) on
// the same differential pairs. Records what a plain LLM reviewer flags so the
// README can compare it honestly with Faultline's executed findings.
// Usage: pnpm exec tsx eval/baseline.ts [itemId ...]

import "dotenv/config";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { buildPairContext } from "./context";
import { REASONING_MODEL, callJson } from "../src/lib/fireworks";

interface GoldItem {
  id: string;
  repo: string;
  fixSha: string;
  blind: boolean;
  note: string;
}

interface BaselineOut {
  findings: { file?: string; description: string }[];
}

function validate(parsed: unknown): BaselineOut {
  const o = parsed as { findings?: unknown };
  if (!Array.isArray(o.findings)) throw new Error("findings array required");
  return {
    findings: (o.findings as Record<string, unknown>[]).slice(0, 10).map((f) => ({
      file: typeof f.file === "string" ? f.file : undefined,
      description: String(f.description ?? "").slice(0, 600),
    })),
  };
}

const RESULTS_PATH = "eval/results/baseline-results.json";

async function main() {
  const gold = JSON.parse(readFileSync("eval/data/goldset.json", "utf8")) as { items: GoldItem[] };
  const filter = process.argv.slice(2);
  const items = filter.length ? gold.items.filter((i) => filter.includes(i.id)) : gold.items;

  mkdirSync("eval/results", { recursive: true });
  const existing: { items: Record<string, unknown> } = existsSync(RESULTS_PATH)
    ? JSON.parse(readFileSync(RESULTS_PATH, "utf8"))
    : { items: {} };

  for (const item of items) {
    try {
      const t0 = Date.now();
      const pr = await buildPairContext(item.repo, item.fixSha);
      const blocks = pr.files
        .map(
          (f) =>
            `### ${f.filename}\n--- BEFORE (base) ---\n${f.baseContent ?? "(unavailable)"}\n--- AFTER (head) ---\n${f.content ?? "(unavailable)"}`,
        )
        .join("\n\n");
      const { data, usage } = await callJson(
        REASONING_MODEL.id,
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
            {
              role: "user",
              content: `Files changed: ${pr.files.map((f) => f.filename).join(", ")}\n\n${blocks}\n\nWhat regressions does this change introduce? JSON only.`,
            },
          ],
          maxTokens: 4000,
          temperature: 0.2,
          reasoningEffort: "low",
        },
        validate,
      );
      existing.items[item.id] = {
        id: item.id,
        note: item.note,
        findings: data.findings,
        costUsd: Number(usage.estCostUsd.toFixed(5)),
        tokPerSec: usage.tokPerSec,
        wallMs: Date.now() - t0,
        servedModel: usage.servedModel,
      };
      writeFileSync(RESULTS_PATH, JSON.stringify(existing, null, 2));
      console.log(`${item.id.padEnd(28)} baseline findings=${data.findings.length} wall=${((Date.now() - t0) / 1000).toFixed(0)}s $${usage.estCostUsd.toFixed(4)}`);
    } catch (e) {
      existing.items[item.id] = { id: item.id, error: String(e).slice(0, 300) };
      writeFileSync(RESULTS_PATH, JSON.stringify(existing, null, 2));
      console.log(`ERROR ${item.id}: ${String(e).slice(0, 160)}`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
