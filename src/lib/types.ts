// Shared contracts — single source of truth for the engine and the UI.
// See AGENTS-PLAN/ARCHITECTURE.md "Contracts".

export type RunStatus =
  | "queued"
  | "fetching"
  | "generating"
  | "sandbox_prep"
  | "baseline"
  | "executing"
  | "verdicting"
  | "done"
  | "failed";

export const RUN_PHASES: RunStatus[] = [
  "queued",
  "fetching",
  "generating",
  "sandbox_prep",
  "baseline",
  "executing",
  "verdicting",
  "done",
];

export interface ModelUsage {
  id: string;
  calls: number;
  tokensIn: number;
  tokensOut: number;
  ms: number;
  tokPerSec: number | null;
  estCostUsd: number;
}

export interface RunStats {
  attacksGenerated: number;
  attacksRun: number;
  survivors: number;
  findings: number;
  preexisting: number;
  errored: number;
  wallMs: number;
  tokensIn: number;
  tokensOut: number;
  estCostUsd: number;
  models: ModelUsage[];
}

export const EMPTY_STATS: RunStats = {
  attacksGenerated: 0,
  attacksRun: 0,
  survivors: 0,
  findings: 0,
  preexisting: 0,
  errored: 0,
  wallMs: 0,
  tokensIn: 0,
  tokensOut: 0,
  estCostUsd: 0,
  models: [],
};

export interface Run {
  id: string;
  createdAt: number;
  prUrl: string;
  repo: string;
  prNumber: number;
  headSha: string;
  baseSha: string;
  status: RunStatus;
  error?: string;
  truncated?: boolean;
  baselinePassed?: boolean | null;
  baselineSummary?: string;
  stats: RunStats;
}

export type AttackPhase =
  | "generating"
  | "repairing"
  | "ready"
  | "error";

export interface ExecResult {
  status: "pass" | "fail" | "error";
  exitCode: number | null;
  output: string;
  ms: number;
}

export type Verdict =
  | "regression"
  | "preexisting"
  | "survived"
  | "errored";

export interface Attack {
  id: string;
  runId: string;
  role: string; // boundary | contract | chaos | repair | challenge
  name: string;
  hypothesis: string;
  intentCheck?: string;
  targetFile?: string;
  testFile: string;
  testCode: string;
  model: string; // requested model ID
  servedModel?: string; // model that actually served the generation turn
  phase: AttackPhase;
  head?: ExecResult;
  base?: ExecResult;
  verdict?: Verdict;
}

export interface ChallengeMessage {
  role: "user" | "assistant";
  text: string;
}

export interface Finding {
  id: string;
  runId: string;
  attackId: string;
  title: string;
  severity: "high" | "medium" | "low";
  hypothesis: string;
  testCode: string;
  crashOutput: string;
  reproCmd: string;
  originModel: string;
  targetFile?: string;
  verdict: "regression";
  unresolvedBaseline?: boolean;
  duplicateCount?: number; // attacks collapsed into this finding's root cause
  challenge?: {
    messages: ChallengeMessage[];
    reAttackId?: string;
    withdrawn?: boolean;
  };
}

export interface LogLine {
  ts: number;
  level: "info" | "warn" | "error";
  text: string;
}

export type SSEEvent =
  | { type: "snapshot"; run: Run; attacks: Attack[]; findings: Finding[]; logs: LogLine[] }
  | { type: "run:status"; status: RunStatus; error?: string; baselinePassed?: boolean | null; baselineSummary?: string; truncated?: boolean }
  | { type: "attack:created"; attack: Attack }
  | { type: "attack:update"; attack: Attack }
  | { type: "finding:new"; finding: Finding }
  | { type: "log"; line: LogLine }
  | { type: "stats"; stats: RunStats }
  | { type: "run:done"; run: Run }
  | { type: "run:error"; error: string };

export const PR_URL_RE =
  /^(?:https:\/\/)?github\.com\/([A-Za-z0-9][A-Za-z0-9_.-]*)\/([A-Za-z0-9][A-Za-z0-9_.-]*)\/pull\/(\d+)\/?$/;

export function parsePrUrl(url: string): { repo: string; prNumber: number } | null {
  const m = url.trim().match(PR_URL_RE);
  if (!m) return null;
  if (m[1].includes("..") || m[2].includes("..")) return null;
  if (m[1].length > 100 || m[2].length > 100) return null;
  const prNumber = Number(m[3]);
  if (!Number.isSafeInteger(prNumber) || prNumber <= 0) return null;
  return { repo: `${m[1]}/${m[2]}`, prNumber };
}

export function newId(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}
