// End-to-end one run through the orchestrator, in-process.
// Usage: pnpm exec tsx scripts/e2e-one-run.ts github.com/owner/repo/pull/N
// Exit 0 when the run reaches 'done' with persisted attacks/stats.

import "dotenv/config";
import { parsePrUrl, newId } from "../src/lib/types";
import * as store from "../src/lib/store";
import { startRun } from "../src/lib/orchestrator";

async function main() {
  const url = process.argv[2];
  if (!url) {
    console.error("usage: tsx scripts/e2e-one-run.ts github.com/owner/repo/pull/N");
    process.exit(2);
  }
  const parsed = parsePrUrl(url);
  if (!parsed) {
    console.error("invalid PR URL");
    process.exit(2);
  }
  const id = newId("run");
  const normalized = url.startsWith("http") ? url : `https://${url}`;
  store.createRun(id, normalized, parsed.repo, parsed.prNumber, Date.now());
  const run = store.getRun(id)!;
  console.log(`run ${id} → ${parsed.repo}#${parsed.prNumber}`);
  const t0 = Date.now();
  startRun(run);

  // poll the store until terminal state
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500));
    const cur = store.getRun(id)!;
    if (cur.status === "done" || cur.status === "failed") {
      const attacks = store.getAttacks(id);
      const findings = store.getFindings(id);
      const out = {
        id,
        status: cur.status,
        error: cur.error,
        wallSec: Number(((Date.now() - t0) / 1000).toFixed(1)),
        stats: cur.stats,
        baselinePassed: cur.baselinePassed,
        truncated: cur.truncated,
        attacks: attacks.map((a) => ({
          name: a.name,
          role: a.role,
          verdict: a.verdict,
          head: a.head?.status,
          base: a.base?.status,
          ms: a.head?.ms,
        })),
        findings: findings.map((f) => ({
          id: f.id,
          title: f.title,
          severity: f.severity,
          originModel: f.originModel,
          reproCmd: f.reproCmd,
          crashHead: f.crashOutput.slice(0, 220),
        })),
      };
      console.log(JSON.stringify(out, null, 2));
      process.exit(cur.status === "done" ? 0 : 1);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
