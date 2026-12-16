// Differential verdict engine — PURE functions, no I/O. Fully unit-tested.
// Verdict semantics (DECISIONS D12):
//   head=fail & base=pass  → regression (a finding)
//   head=fail & base=fail  → preexisting (context card, not a finding)
//   head=pass              → survived
//   exec error (after repair) → errored (shown, counted honestly)

import type { Attack, ExecResult, Finding, RunStats, Verdict } from "./types";
import { newId } from "./types";

export function classifyAttack(head: ExecResult, base: ExecResult): Verdict {
  if (head.status === "error") return "errored";
  if (head.status === "pass") return "survived";
  // head failed
  if (base.status === "error") return "errored";
  if (base.status === "pass") return "regression";
  return "preexisting";
}

const CRASH_RE = /(TypeError|ReferenceError|SyntaxError|RangeError|EvalError|Unhandled|Cannot read|is not a function)/i;
const GENERIC_ERROR_RE = /(?:^|[\s\n])Error:/;
const ASSERT_RE = /(AssertionError|expected|toBe|toEqual|toThrow|assert)/i;

/** Coarse severity heuristic — deterministic from the failure output. */
export function severityFor(head: ExecResult): Finding["severity"] {
  if (head.status !== "fail") return "low";
  if (CRASH_RE.test(head.output) || GENERIC_ERROR_RE.test(head.output)) return "high";
  if (ASSERT_RE.test(head.output)) return "medium";
  return "low";
}

/** The copyable repro sequence for a finding (honest, runnable). */
export function buildReproCmd(headSha: string, testFile: string, runner: string | null): string {
  const run =
    runner === "jest"
      ? `npx jest ${testFile}`
      : runner === "node:test"
        ? `node --test ${testFile}`
        : `npx vitest run ${testFile}`;
  return `git checkout ${headSha} && ${run}`;
}

/** Extract the most useful part of a runner's output for the crash card. */
export function trimCrashOutput(output: string, maxChars = 4000): string {
  const cleaned = output.replace(/\x1b\[[0-9;]*m/g, "").trim();
  if (cleaned.length <= maxChars) return cleaned;
  // Keep the tail (where assertion errors / stacks live) plus a head marker.
  return `…(${cleaned.length - maxChars} chars trimmed)…\n` + cleaned.slice(-maxChars);
}

/**
 * Root-cause signature of a crash output: the first meaningful error line,
 * stripped of file paths, line numbers, and concrete values so that attacks
 * hitting the same bug collapse into one finding.
 */
export function crashSignature(output: string): string {
  const clean = output.replace(/\x1b\[[0-9;]*m/g, "");
  const lines = clean.split("\n").map((l) => l.trim());
  const errLine =
    lines.find((l) => /(AssertionError|TypeError|ReferenceError|RangeError|SyntaxError|Error:|→)/.test(l)) ??
    lines.find((l) => l.length > 0) ??
    "unknown";
  return errLine
    .replace(/^[×✗→❯]+\s*/u, "")
    .replace(/\/[A-Za-z0-9._/-]+\.(?:[cm]?[jt]sx?):\d+(?::\d+)?/g, "<file>")
    .replace(/'[^']*'/g, "'…'")
    .replace(/"[^"]*"/g, '"…"')
    .replace(/\b\d+(?:\.\d+)?\b/g, "N")
    .slice(0, 160)
    .toLowerCase();
}

/** Group regression attacks by root cause; keep the first as representative. */
export function clusterRegressions(
  attacks: Attack[],
): { representative: Attack; duplicates: number }[] {
  const groups = new Map<string, { representative: Attack; duplicates: number }>();
  for (const a of attacks) {
    if (a.verdict !== "regression" || !a.head) continue;
    const sig = `${a.targetFile ?? ""}|${crashSignature(a.head.output)}`;
    const g = groups.get(sig);
    if (g) g.duplicates += 1;
    else groups.set(sig, { representative: a, duplicates: 1 });
  }
  return [...groups.values()];
}

export function makeFinding(
  runId: string,
  headSha: string,
  attack: Attack,
  runner: string | null,
  unresolvedBaseline: boolean,
): Finding {
  const head = attack.head!;
  return {
    id: newId("fnd"),
    runId,
    attackId: attack.id,
    title: attack.name.slice(0, 140),
    severity: severityFor(head),
    hypothesis: attack.hypothesis,
    testCode: attack.testCode,
    crashOutput: trimCrashOutput(head.output),
    reproCmd: buildReproCmd(headSha, attack.testFile, runner),
    originModel: attack.servedModel ?? attack.model,
    targetFile: attack.targetFile,
    verdict: "regression",
    ...(unresolvedBaseline ? { unresolvedBaseline: true } : {}),
  };
}

/** Roll verdicts into stats (attacks already carry verdicts). */
export function rollupStats(
  attacks: Attack[],
  base: Pick<RunStats, "attacksGenerated" | "wallMs" | "tokensIn" | "tokensOut" | "estCostUsd" | "models">,
): RunStats {
  const stats: RunStats = {
    ...base,
    attacksRun: 0,
    survivors: 0,
    findings: 0,
    preexisting: 0,
    errored: 0,
  };
  for (const a of attacks) {
    if (a.head || a.base) stats.attacksRun++;
    switch (a.verdict) {
      case "regression":
        stats.findings++;
        break;
      case "survived":
        stats.survivors++;
        break;
      case "preexisting":
        stats.preexisting++;
        break;
      case "errored":
        stats.errored++;
        break;
    }
  }
  return stats;
}
