// T07 verify: real PR → context → 3 generation personas. Prints counts,
// timings, tok/s, and a sample attack. No sandbox needed (execution is T08).
// Usage: pnpm exec tsx scripts/e2e-generate.ts github.com/owner/repo/pull/N

import "dotenv/config";
import { parsePrUrl } from "../src/lib/types";
import { fetchPrContext } from "../src/lib/github";
import { GENERATION_ROLES, type CallUsage } from "../src/lib/fireworks";
import { generateAttacksForRole } from "../src/lib/attacks";

async function main() {
  const url = process.argv[2] ?? "github.com/honojs/hono/pull/4293";
  const parsed = parsePrUrl(url);
  if (!parsed) throw new Error("invalid PR URL");
  const [owner, repo] = parsed.repo.split("/");

  const t0 = Date.now();
  const pr = await fetchPrContext(owner, repo, parsed.prNumber);
  console.log(`context: ${pr.files.length} files, ${pr.totalDiffLines} lines, runner=${pr.runner} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);

  let total = 0;
  const genStart = Date.now();
  const settled = await Promise.allSettled(
    GENERATION_ROLES.map((r) => generateAttacksForRole(r, pr)),
  );
  let est = 0;
  for (let i = 0; i < settled.length; i++) {
    const res = settled[i];
    const role = GENERATION_ROLES[i];
    if (res.status === "fulfilled") {
      total += res.value.drafts.length;
      const u: CallUsage = res.value.usage;
      est += u.estCostUsd;
      console.log(
        `${role.key.padEnd(9)} ${res.value.drafts.length} attacks · served=${u.servedModel ?? "?"} · ttft=${u.msFirstToken}ms · tok/s=${u.tokPerSec} · $${u.estCostUsd.toFixed(5)}`,
      );
      const first = res.value.drafts[0];
      console.log(`          e.g. ${first.name} — ${first.hypothesis.slice(0, 110)}`);
      console.log(`          file: ${first.testFile}`);
    } else {
      console.error(`${role.key} FAILED: ${String(res.reason).slice(0, 250)}`);
    }
  }
  const genMs = Date.now() - genStart;
  console.log(`\nTOTAL: ${total} attacks in ${(genMs / 1000).toFixed(1)}s · est $${est.toFixed(4)}`);
  console.log(`gate: ${total >= 12 && genMs <= 40000 ? "PASS" : "FAIL"} (>=12 attacks, <=40s)`);
  process.exit(total >= 12 && genMs <= 40000 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
