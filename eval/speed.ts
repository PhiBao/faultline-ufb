// Speed ablation: same 4-persona attack generation on the same real diff via
// Nexus Auto (`auto`, routes to ultra-fast open models) vs the standard-tier
// router (`firerouter` → deepseek-v4p1-flash-1214). Measures wall time,
// tokens, measured tok/s and estimated cost. Writes eval/results/speed.json.
// Usage: pnpm exec tsx eval/speed.ts

import "dotenv/config";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { buildPairContext } from "./context";
import { GENERATION_ROLES, callJsonWithFallback } from "../src/lib/fireworks";
import { buildRolePrompt, validateDrafts } from "../src/lib/attacks";

async function runRouter(modelId: string, pr: Awaited<ReturnType<typeof buildPairContext>>) {
  const t0 = Date.now();
  const settled = await Promise.allSettled(
    GENERATION_ROLES.map(async (role) => {
      const r0 = Date.now();
      const spec =
        modelId === "auto"
          ? { ...role, id: "auto", fallbacks: ["firerouter"] }
          : { ...role, id: "firerouter", fallbacks: [] as string[] };
      const { data, usage } = await callJsonWithFallback(
        spec,
        {
          messages: buildRolePrompt(role, pr),
          maxTokens: 12000,
          temperature: 0.8,
          reasoningEffort: "low",
          rejectSlowRoutes: modelId === "auto",
        },
        validateDrafts,
      );
      return { role: role.key, attacks: data.length, ms: Date.now() - r0, usage };
    }),
  );
  const wallMs = Date.now() - t0;
  const ok = settled.filter((s) => s.status === "fulfilled") as PromiseFulfilledResult<{
    role: string;
    attacks: number;
    ms: number;
    usage: import("../src/lib/fireworks").CallUsage;
  }>[];
  const failed = settled.length - ok.length;
  const attacks = ok.reduce((a, x) => a + x.value.attacks, 0);
  const tokensIn = ok.reduce((a, x) => a + x.value.usage.tokensIn, 0);
  const tokensOut = ok.reduce((a, x) => a + x.value.usage.tokensOut, 0);
  const cost = ok.reduce((a, x) => a + x.value.usage.estCostUsd, 0);
  const tps = ok.map((x) => x.value.usage.tokPerSec ?? 0).filter((x) => x > 0);
  return {
    modelId,
    wallMs,
    attacks,
    personasOk: ok.length,
    personasFailed: failed,
    tokensIn,
    tokensOut,
    medianTokPerSec: tps.length ? Number(tps.sort((a, b) => a - b)[Math.floor(tps.length / 2)].toFixed(1)) : null,
    estCostUsd: Number(cost.toFixed(5)),
    perPersona: ok.map((x) => ({
      role: x.value.role,
      attacks: x.value.attacks,
      ms: x.value.ms,
      served: x.value.usage.servedModel,
      tokPerSec: x.value.usage.tokPerSec,
    })),
  };
}

async function main() {
  const gold = JSON.parse(readFileSync("eval/data/goldset.json", "utf8")) as {
    items: { id: string; repo: string; fixSha: string }[];
  };
  const item = gold.items.find((i) => i.id === "slugify-options-undefined") ?? gold.items[0];
  const pr = await buildPairContext(item.repo, item.fixSha);
  console.log(`context: ${item.id} (${pr.files.map((f) => f.filename).join(", ")})`);

  const TRIALS = Number(process.env.SPEED_TRIALS ?? 3);
  const med = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? Number(s[Math.floor(s.length / 2)].toFixed(1)) : null;
  };
  const autoTrials = [];
  const stdTrials = [];
  for (let i = 0; i < TRIALS; i++) {
    const a = await runRouter("auto", pr);
    autoTrials.push(a);
    console.log(`auto   trial ${i + 1}: wall ${(a.wallMs / 1000).toFixed(1)}s · ${a.attacks} attacks · ${a.medianTokPerSec} tok/s · $${a.estCostUsd} · served ${a.perPersona.map((x) => x.served).join(",")}`);
    const st = await runRouter("firerouter", pr);
    stdTrials.push(st);
    console.log(`firert trial ${i + 1}: wall ${(st.wallMs / 1000).toFixed(1)}s · ${st.attacks} attacks · ${st.medianTokPerSec} tok/s · $${st.estCostUsd} · served ${st.perPersona.map((x) => x.served).join(",")}`);
  }
  const auto = { ...autoTrials[0], trials: autoTrials, medianWallMs: med(autoTrials.map((x) => x.wallMs)), medianTokPerSecAcrossTrials: med(autoTrials.map((x) => x.medianTokPerSec ?? 0)), medianCostAcrossTrials: med(autoTrials.map((x) => x.estCostUsd)) };
  const standard = { ...stdTrials[0], trials: stdTrials, medianWallMs: med(stdTrials.map((x) => x.wallMs)), medianTokPerSecAcrossTrials: med(stdTrials.map((x) => x.medianTokPerSec ?? 0)), medianCostAcrossTrials: med(stdTrials.map((x) => x.estCostUsd)) };

  const out = {
    date: new Date().toISOString(),
    context: { item: item.id, repo: item.repo, files: pr.files.map((f) => f.filename) },
    note: "Same 4 adversarial personas, same prompt, same real diff, 4 parallel turns per router. auto routes to Fireworks-hosted open models (observed served model per persona); firerouter serves standard-tier deepseek-v4p1-flash-1214. tok/s measured from stream deltas; cost is an estimate at published rates.",
    auto,
    standard,
    ratio: {
      wallSpeedup: auto.medianWallMs && standard.medianWallMs ? Number((standard.medianWallMs / auto.medianWallMs).toFixed(2)) : null,
      tokPerSecRatio: auto.medianTokPerSecAcrossTrials && standard.medianTokPerSecAcrossTrials ? Number((auto.medianTokPerSecAcrossTrials / standard.medianTokPerSecAcrossTrials).toFixed(2)) : null,
    },
  };
  mkdirSync("eval/results", { recursive: true });
  writeFileSync("eval/results/speed.json", JSON.stringify(out, null, 2));
  console.log("wrote eval/results/speed.json");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
