// Report generator: joins goldset results + baseline comparison into
// eval/results/report.json and eval/results/table.md (used in the README).
// Usage: pnpm exec tsx eval/report.ts

import { readFileSync, writeFileSync, existsSync } from "node:fs";

interface GoldItem {
  id: string;
  repo: string;
  fixSha: string;
  blind: boolean;
  note: string;
}
interface GoldResult {
  id: string;
  reproduced?: boolean;
  regressionAttacks?: number;
  clusters?: { title: string; duplicates: number; signature: string }[];
  counts?: { generated: number; runnable: number; survived: number; preexisting: number; errored: number };
  baselinePassed?: boolean | null;
  servedModels?: string[];
  peakTokPerSec?: number;
  costUsd?: number;
  tokensIn?: number;
  tokensOut?: number;
  wallMs?: number;
  error?: string;
}
interface BaselineResult {
  id: string;
  findings?: { file?: string; description: string }[];
  costUsd?: number;
  wallMs?: number;
  error?: string;
}

const STOP = new Set([
  "the", "and", "for", "with", "that", "this", "from", "when", "into", "over", "some", "characters",
  "option", "options", "fix", "fixed", "bug", "issue", "using", "make", "makes", "does", "should",
]);

function contentWords(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP.has(w));
}

/** Heuristic: does a baseline finding's text overlap the known-bug note? */
function baselineHeuristic(note: string, findings: { file?: string; description: string }[]): boolean {
  const noteWords = new Set(contentWords(note));
  for (const f of findings) {
    const words = new Set(contentWords(f.description));
    let overlap = 0;
    for (const w of noteWords) if (words.has(w)) overlap++;
    if (overlap >= 2) return true;
  }
  return false;
}

function main() {
  const gold = JSON.parse(readFileSync("eval/data/goldset.json", "utf8")) as { items: GoldItem[] };
  const results = existsSync("eval/results/goldset-results.json")
    ? (JSON.parse(readFileSync("eval/results/goldset-results.json", "utf8")) as { items: Record<string, GoldResult> })
    : { items: {} };
  const baseline = existsSync("eval/results/baseline-results.json")
    ? (JSON.parse(readFileSync("eval/results/baseline-results.json", "utf8")) as { items: Record<string, BaselineResult> })
    : { items: {} };
  // Optional documented manual review of baseline outputs (human-checked).
  const manual = existsSync("eval/results/manual-baseline.json")
    ? (JSON.parse(readFileSync("eval/results/manual-baseline.json", "utf8")) as Record<string, { flagged: boolean; reason: string }>)
    : {};

  const rows = gold.items.map((item) => {
    const r = results.items[item.id];
    const b = baseline.items[item.id];
    const heuristic = b?.findings ? baselineHeuristic(item.note, b.findings) : false;
    const m = manual[item.id];
    return {
      id: item.id,
      repo: item.repo,
      blind: item.blind,
      knownBug: item.note,
      faultlineReproduced: !!r?.reproduced,
      faultlineClusters: r?.clusters?.length ?? 0,
      faultlineAttacks: r?.counts?.generated ?? 0,
      faultlineRunnable: r?.counts?.runnable ?? 0,
      baselineFlagged: m ? m.flagged : heuristic,
      baselineFlaggedHeuristic: heuristic,
      baselineFindingsCount: b?.findings?.length ?? 0,
      wallSec: r?.wallMs ? Number((r.wallMs / 1000).toFixed(1)) : null,
      costUsd: r?.costUsd ?? null,
      peakTokPerSec: r?.peakTokPerSec ?? null,
      error: r?.error ?? null,
    };
  });

  const ran = rows.filter((r) => !r.error);
  const reproduced = ran.filter((r) => r.faultlineReproduced);
  const blind = ran.filter((r) => r.blind);
  const blindReproduced = blind.filter((r) => r.faultlineReproduced);
  const baselineFlagged = ran.filter((r) => r.baselineFlagged);
  const totalCost = ran.reduce((a, r) => a + (r.costUsd ?? 0), 0) + Object.values(baseline.items).reduce((a, b) => a + (b.costUsd ?? 0), 0);
  const avgWall = ran.length ? ran.reduce((a, r) => a + (r.wallSec ?? 0), 0) / ran.length : 0;

  const cleanBaseline = existsSync("eval/results/baseline-clean.json")
    ? JSON.parse(readFileSync("eval/results/baseline-clean.json", "utf8"))
    : null;

  const report = {
    generatedAt: new Date().toISOString(),
    note: "Gold set = real historical bug-fix commits, presented as differential pairs (head=buggy state, base=fixed state, fix/test files hidden). Reproduced = at least one generated attack fails on the buggy state and passes on the fixed state. Baseline = single-model review (opinions only, no execution) on the same pair. Honest framing: the baseline identifies the known bug in prose on most/all small pairs too — Faultline's contribution is executed proof (repro), not raw spotting. On the clean PR hono#4293 both report zero findings.",
    cleanPrCheck: cleanBaseline,
    totals: {
      items: gold.items.length,
      ran: ran.length,
      reproduced: reproduced.length,
      reproductionRate: ran.length ? Number((reproduced.length / ran.length).toFixed(3)) : 0,
      blindItems: blind.length,
      blindReproduced: blindReproduced.length,
      baselineFlagged: baselineFlagged.length,
      baselineFlagRate: ran.length ? Number((baselineFlagged.length / ran.length).toFixed(3)) : 0,
      avgWallSec: Number(avgWall.toFixed(1)),
      totalCostUsd: Number(totalCost.toFixed(4)),
    },
    rows,
    raw: { goldsetResults: "eval/results/goldset-results.json", baselineResults: "eval/results/baseline-results.json" },
  };
  writeFileSync("eval/results/report.json", JSON.stringify(report, null, 2));

  const md = [
    "| Item | Blind | Known bug | Faultline reproduced | Clusters / attacks | Baseline (opinions) flagged | Wall | Est. cost |",
    "|---|---|---|---|---|---|---|---|",
    ...rows.map(
      (r) =>
        `| ${r.id} | ${r.blind ? "yes" : ""} | ${r.knownBug} | ${r.faultlineReproduced ? "**yes**" : "no"} | ${r.faultlineClusters} / ${r.faultlineAttacks} | ${r.baselineFlagged ? "yes" : "no"} | ${r.wallSec ?? "—"}s | ${r.costUsd != null ? "$" + r.costUsd.toFixed(3) : "—"} |`,
    ),
    "",
    `**Totals**: ${reproduced.length}/${ran.length} bugs reproduced (blind: ${blindReproduced.length}/${blind.length}) · baseline flagged ${baselineFlagged.length}/${ran.length} · avg wall ${avgWall.toFixed(0)}s/item · total est. cost $${totalCost.toFixed(2)}.`,
  ].join("\n");
  writeFileSync("eval/results/table.md", md + "\n");
  console.log(md);
}

main();
