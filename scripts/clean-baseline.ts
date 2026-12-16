// Precision comparison: run the single-model-review baseline on a real clean
// PR (hono#4293 — Faultline verdict: 18 attacks, 0 findings, 18 survived)
// to see whether prose review raises alarms where execution finds none.
// Usage: pnpm exec tsx scripts/clean-baseline.ts

import "dotenv/config";
import { writeFileSync, mkdirSync } from "node:fs";
import { fetchPrContext } from "../src/lib/github";
import { REASONING_MODEL, callJson } from "../src/lib/fireworks";

async function main() {
  const pr = await fetchPrContext("honojs", "hono", 4293);
  const blocks: string[] = [];
  for (const f of pr.files) {
    let base = "(unavailable)";
    try {
      const r = await fetch(`https://raw.githubusercontent.com/${pr.repo}/${pr.baseSha}/${f.filename}`);
      if (r.ok) base = await r.text();
    } catch {
      /* keep unavailable */
    }
    blocks.push(
      `### ${f.filename}\n--- BEFORE (base) ---\n${base}\n--- AFTER (head) ---\n${f.content ?? "(unavailable)"}`,
    );
  }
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
          content: `Files changed: ${pr.files.map((f) => f.filename).join(", ")}\n\n${blocks.join("\n\n")}\n\nWhat regressions does this change introduce? JSON only.`,
        },
      ],
      maxTokens: 4000,
      temperature: 0.2,
      reasoningEffort: "low",
    },
    (parsed) => {
      const o = parsed as { findings?: unknown };
      if (!Array.isArray(o.findings)) throw new Error("findings array required");
      return {
        findings: (o.findings as Record<string, unknown>[]).slice(0, 10).map((f) => ({
          file: typeof f.file === "string" ? f.file : undefined,
          description: String(f.description ?? "").slice(0, 600),
        })),
      };
    },
  );
  mkdirSync("eval/results", { recursive: true });
  const out = {
    pr: "honojs/hono#4293",
    faultlineVerdict: { attacks: 18, survived: 18, findings: 0 },
    baselineFindings: data.findings,
    baselineCount: data.findings.length,
    costUsd: Number(usage.estCostUsd.toFixed(5)),
    servedModel: usage.servedModel,
  };
  writeFileSync("eval/results/baseline-clean.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
