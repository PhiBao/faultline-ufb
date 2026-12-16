// T04 SPIKE: E2B execution engine on a real repo at two refs.
// PASS gate (DECISIONS D10): boot → clone a small public repo → npm ci →
// run one vitest file → capture output, all within 3 minutes (per sandbox).
// Usage: pnpm exec tsx scripts/spike-sandbox.ts [github.com/owner/repo/pull/N]

import "dotenv/config";
import { ExecSandbox, prepareRepo, runBaseline, runAttack, attackCommand } from "../src/lib/sandbox";
import { parsePrUrl } from "../src/lib/types";

const DEFAULT = "github.com/honojs/hono/pull/4293";

async function main() {
  const url = process.argv[2] ?? DEFAULT;
  const parsed = parsePrUrl(url);
  if (!parsed) throw new Error("invalid PR URL");
  const [owner, repoName] = parsed.repo.split("/");
  const repo = `${owner}/${repoName}`;

  // Resolve head/base SHAs via the GitHub API (same as the product path).
  const pr = await fetch(`https://api.github.com/repos/${repo}/pulls/${parsed.prNumber}`, {
    headers: { "User-Agent": "faultline-spike", Accept: "application/vnd.github+json" },
  }).then((r) => r.json() as Promise<{ head: { sha: string }; base: { sha: string } }>);

  const results: Record<string, unknown> = {};
  for (const [label, sha] of [["head", pr.head.sha], ["base", pr.base.sha]] as const) {
    const t0 = Date.now();
    const sbx = await ExecSandbox.create(300_000);
    const bootMs = Date.now() - t0;
    try {
      const prep = await prepareRepo(sbx, repo, sha);
      if (!prep.ok) {
        results[label] = { bootMs, error: prep.reason };
        console.error(`${label}: FAIL ${prep.reason}`);
        continue;
      }
      const base = await runBaseline(sbx, "vitest");
      // Run one real test file from the repo through the same code path an
      // attack will use (attack runner path, existing file).
      const r = await sbx.run(attackCommand("src/utils/cookie.test.ts", "vitest"), {
        timeoutMs: 65_000,
        cwd: "/home/user/repo",
      });
      const out = (r.stdout + "\n" + r.stderr).trim();
      const totalMs = Date.now() - t0;
      results[label] = {
        bootMs,
        installMs: prep.installMs,
        baselineMs: base.result.ms,
        baselineStatus: base.result.status,
        baselineCmd: base.cmd,
        sampleTestMs: r.ms,
        sampleTestExit: r.exitCode,
        sampleTestHead: out.slice(0, 300),
        totalMs,
      };
      console.log(
        `${label}: boot=${bootMs}ms install=${prep.installMs}ms baseline=${base.result.status}(${base.result.ms}ms) sampleTest=${r.exitCode === 0 ? "pass" : "fail"}(${r.ms}ms) TOTAL=${(totalMs / 1000).toFixed(1)}s`,
      );
    } finally {
      await sbx.kill();
    }
  }

  const head = results.head as { totalMs?: number; baselineStatus?: string; sampleTestExit?: number } | undefined;
  const pass = !!head && head.baselineStatus === "pass" && head.sampleTestExit === 0 && (head.totalMs ?? 1e9) <= 180_000;
  console.log("\nT04 gate:", pass ? "PASS" : "FAIL");
  console.log(JSON.stringify(results, null, 2).slice(0, 1500));
  process.exit(pass ? 0 : 1);
}

main().catch((e) => {
  console.error("spike crashed:", e);
  process.exit(1);
});
